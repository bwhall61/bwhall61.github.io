const dialog = document.querySelector('dialog');
const labels = [...document.querySelectorAll('main button')];
const sections = [...dialog.querySelectorAll('.content')];
const tabs = labels.map(label => {
    const tab = label.cloneNode(true);
    dialog.querySelector('nav').append(tab);
    label.addEventListener('click', () => showSection(tab));
    tab.addEventListener('click', () => showSection(tab));
    return tab;
});

function showSection(tab) {
    if (dialog.open && tab.hasAttribute('aria-current')) return;
    for (const button of tabs) {
        if (button === tab) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
    for (const section of sections) {
        section.hidden = section.id !== tab.dataset.page + '-content';
        if (!section.hidden) section.scrollTop = 0;
    }
    if (!dialog.open) dialog.showModal();
    tab.focus();
    moveTo?.(tabs.indexOf(tab));
}

document.querySelector('#close').onclick = () => dialog.close();
dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
});

const stage = document.querySelector('main');
let moveTo;
dialog.addEventListener('close', () => {
    if (!dialog.open) moveTo?.(-1);
});

// Rotate the vector from the model center to the selected atom onto +Y.
function pointUp(atom, view) {
    const x = atom.x + view[0], y = atom.y + view[1], z = atom.z + view[2];
    const q = [-z, 0, x, Math.hypot(x, y, z) + y];
    const length = Math.hypot(...q);
    return length < 1e-8 ? [1, 0, 0, 0] : q.map(n => n / length);
}

async function loadMolecule() {
    const id = Math.floor(Math.random() * 15);
    const response = await fetch('sdfs/' + id + '.sdf');
    if (!response.ok) throw new Error('Could not load molecule');
    const viewer = $3Dmol.createViewer('moleculeViewer', {
        disableFog: true, backgroundAlpha: 0, antialias: true
    });
    viewer.addModel(await response.text(), 'sdf');
    viewer.setStyle({}, {
        stick: {radius: .18, color: '#a5afc4'},
        sphere: {radius: .5, colorscheme: {
            C: '#8455cf', O: '#ed4956', N: '#367fff',
            Cl: '#36bc87', S: '#e2bc49', F: '#55cde9'
        }}
    });
    const atoms = viewer.selectedAtoms({});
    if (atoms.length < labels.length) throw new Error('Incomplete molecule');

    function fit() {
        viewer.resize();
        viewer.zoomTo();
        const {width, height} = stage.getBoundingClientRect();
        viewer.zoom(Math.max(80, Math.min(width - 116, height * .82)) / height);
        return viewer.getView();
    }

    let home = fit();
    viewer.render();
    // Pick distinct outer atoms near the four corners of the initial view.
    const available = viewer.modelToScreen(atoms).map((point, i) => ({...point, atom: atoms[i]}));
    const anchors = labels.map((label, i) => {
        const x = i % 2 ? stage.clientWidth : 0;
        const y = i > 1 ? stage.clientHeight : 0;
        const distance = point => Math.hypot(point.x - x, point.y - y);
        available.sort((a, b) => distance(a) - distance(b));
        const {atom} = available.shift();
        viewer.setClickable({index: atom.index}, true, () => showSection(tabs[i]));
        return atom;
    });

    let active = -1;
    let frame = 0;
    let offset = {x: 0, y: 0};
    viewer.render();
    stage.classList.add('ready');

    function positionLabels() {
        const rect = stage.getBoundingClientRect();
        const points = viewer.modelToScreen(anchors);
        points.forEach((point, i) => {
            point.x -= rect.left + window.scrollX;
            point.y -= rect.top + window.scrollY;
            point.atomX = point.x;
            point.atomY = point.y;
            point.width = labels[i].offsetWidth;
            if (active < 0) {
                const edge = point.width / 2 + 4;
                point.x = Math.max(edge, Math.min(rect.width - edge, point.x));
                point.y = Math.max(24, Math.min(rect.height - 24, point.y));
            }
        });
        // Separate labels when two atoms line up along the viewing axis.
        if (active < 0) {
            const placed = [];
            for (const point of points) {
                const base = point.y;
                for (const dy of [0, 48, -48, 96, -96, 144, -144]) {
                    const y = base + dy;
                    if (y < 22 || y > rect.height - 22) continue;
                    if (placed.every(p => Math.abs(p.x - point.x) >= (p.width + point.width) / 2 + 4 || Math.abs(p.y - y) >= 47)) {
                        point.y = y;
                        break;
                    }
                }
                placed.push(point);
            }
        }
        labels.forEach((label, i) => {
            // Track the atom immediately, easing only the collision adjustment.
            const {x, y, atomX, atomY} = points[i];
            label.style.translate = `calc(${atomX}px - 50%) calc(${atomY}px - 50%)`;
            label.style.transform = `translate(${x - atomX}px, ${y - atomY}px)`;
        });
        return points;
    }

    function shift(x, y) {
        offset = {x, y};
        stage.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    }

    moveTo = (index, instant = false) => {
        cancelAnimationFrame(frame);
        const from = viewer.getView();
        const start = offset;
        if (active < 0 && index >= 0 && !frame) home = from;
        active = index;
        const opening = index >= 0;
        const target = home.slice();
        let end = {x: 0, y: 0};
        if (opening) {
            target.splice(4, 4, ...pointUp(anchors[index], home));
            // Measure the final projection before painting. Translate the entire
            // scene by an absolute amount, never by a prior animation's delta.
            viewer.setView(target);
            const atom = positionLabels()[index];
            const panel = dialog.getBoundingClientRect();
            end = {x: panel.left + panel.width / 2 - atom.x, y: dialog.offsetTop / 2 - atom.y};
        }
        labels.forEach((label, i) => {
            label.classList.toggle('selected', i === index);
            label.style.scale = i === index ? Math.min(2.4, dialog.offsetTop / 44) : 1;
        });

        // Antipodal quaternions represent the same orientation. Take the short arc.
        if (target.slice(4).reduce((sum, n, i) => sum + n * from[i + 4], 0) < 0) {
            for (let i = 4; i < 8; i++) target[i] *= -1;
        }
        const duration = instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 720;
        const startTime = performance.now();
        function tick(now) {
            const t = duration ? Math.min(1, Math.max(0, (now - startTime) / duration)) : 1;
            const ease = t * t * (3 - 2 * t);
            const view = from.map((v, i) => v + (target[i] - v) * ease);
            const length = Math.hypot(...view.slice(4));
            for (let i = 4; i < 8; i++) view[i] /= length;
            viewer.setView(view);
            shift(start.x + (end.x - start.x) * ease, start.y + (end.y - start.y) * ease);
            frame = t < 1 ? requestAnimationFrame(tick) : 0;
        }
        tick(startTime);
    };

    viewer.setViewChangeCallback(positionLabels);
    new ResizeObserver(() => {
        const rotation = active < 0 && !frame ? viewer.getView().slice(4) : home.slice(4);
        home = [...fit().slice(0, 4), ...rotation];
        moveTo(active, true);
    }).observe(stage);
}

loadMolecule().catch(error => {
    console.warn('Molecule unavailable', error);
    stage.classList.remove('ready');
});
