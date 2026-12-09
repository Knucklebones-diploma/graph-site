// Просмотр решений из *.values.bin. Переходы строятся по правилам игры.
//
// Ветки раскрываются по клику. Повтор позиции на текущем пути помечается
// и дальше не раскрывается.

class GraphExplorer {
    constructor(values) {
        this.values = values;
        this.expanded = new Set();   // ключи путей, а не id: один id встречается во многих местах
        this.container = document.getElementById('tree');
    }

    // Одна доска сеткой. grid приходит из GraphData.annotateBoards и уже
    // содержит пометки: какая кость только что положена, где сбили.
    renderBoard(side, cols, label, note, moves) {
        const wrapper = document.createElement('div');
        wrapper.className = 'board-wrapper' + (moves ? ' moving' : '');

        const boardBox = document.createElement('div');
        boardBox.className = 'board';

        const grid = document.createElement('div');
        grid.className = 'board-grid';
        grid.style.setProperty('--cols', cols);

        for (const row of side.grid) {
            for (const cell of row) {
                const element = document.createElement('div');
                element.className = 'board-cell' +
                    (cell.placed ? ' placed' : '') +
                    (cell.wiped ? ' wiped' : '');
                if (cell.value !== null) element.textContent = cell.value;
                grid.appendChild(element);
            }
        }

        boardBox.appendChild(grid);
        wrapper.appendChild(boardBox);

        const caption = document.createElement('div');
        caption.className = 'board-caption';
        caption.innerHTML = `<span class="board-label">${label}</span>` +
            `<span class="board-score">${side.score}</span>` +
            (moves ? '<span class="board-turn">◀ ходит</span>' : '') +
            (note ? `<span class="board-note">${note}</span>` : '');
        wrapper.appendChild(caption);

        return wrapper;
    }

    // Сверху всегда первый игрок, снизу второй — независимо от того, чей ход
    renderBoards(id, parentId, roll, depth) {
        const pos = GraphData.annotateBoards(id, parentId, roll);
        const boards = document.createElement('div');
        boards.className = 'node-boards';

        for (const player of GraphData.byPlayer(pos, depth)) {
            // подсветки лежат на разных досках: положенная кость — у того, кто
            // только что сходил, след от сбивания — у того, кто ходит сейчас
            const note = player.moves
                ? (pos.move && pos.move.wiped ? 'здесь сбили' : null)
                : (pos.move ? `положил ${roll}` : null);

            boards.appendChild(this.renderBoard(
                player.side, pos.cols,
                `игрок ${player.number}`, note, player.moves));
        }

        return boards;
    }

    // path хранит предков этого узла для обнаружения циклов.
    renderNode(id, result, roll, parentElement, path) {
        const pathKey = path.concat(id).join('>');
        const repeats = path.includes(id);
        const terminal = GraphData.isTerminal(id);
        const expandable = !terminal && !repeats;
        const expanded = expandable && this.expanded.has(pathKey);

        const nodeElement = document.createElement('div');
        nodeElement.className = 'node';

        const content = document.createElement('div');
        content.className = 'node-content' +
            (expandable ? ' has-children' : '') +
            (expanded ? ' expanded' : '');

        const badges = [];
        if (roll !== null) badges.push(`<span class="badge roll">кубик ${roll}</span>`);
        if (terminal) badges.push('<span class="badge terminal">партия окончена</span>');
        if (repeats) badges.push('<span class="badge cycle">↩ позиция уже была на этом пути</span>');

        content.innerHTML = `
            <span class="toggle"></span>
            ${badges.join('')}
            <span class="node-result">${GraphData.formatResult(result)}</span>
            <span class="node-id">${id}</span>
        `;

        if (expandable) {
            content.addEventListener('click', event => {
                event.stopPropagation();
                this.toggle(pathKey, nodeElement, id, path);
            });
        }

        nodeElement.appendChild(content);
        nodeElement.appendChild(
            this.renderBoards(id, path[path.length - 1], roll, path.length));
        parentElement.appendChild(nodeElement);

        if (expanded) this.expand(id, nodeElement, path);

        return nodeElement;
    }

    expand(id, nodeElement, path) {
        const children = document.createElement('div');
        children.className = 'children';
        children.textContent = 'Читаем оценки ходов…';
        nodeElement.appendChild(children);
        this.renderChildren(id, children, path.concat(id));
    }

    async renderChildren(id, container, path) {
        try {
            const groups = await Promise.all(
                GraphData.childrenByRoll(id, this.values.config.diceSides).map(async ({roll, ids}) => ({
                    roll,
                    children: await Promise.all(ids.map(async childId => ({
                        id: childId,
                        result: await this.values.get(childId)
                    })))
                }))
            );
            // Пока читались оценки, пользователь мог свернуть ветку или сменить файл.
            if (!container.isConnected) return;

            const fragment = document.createDocumentFragment();
            for (const {roll, children} of groups) {
                const group = document.createElement('div');
                group.className = 'children-group';
                const header = document.createElement('div');
                header.className = 'group-header';
                header.textContent = `выпало ${roll}`;
                group.appendChild(header);

                // В дочерней позиции ходит соперник, поэтому выбираем минимум его оценки.
                const best = Math.min(...children.map(child => child.result));
                for (const child of children) {
                    const element = this.renderNode(child.id, child.result, roll, group, path);
                    if (child.result === best) element.classList.add('best-move');
                }
                fragment.appendChild(group);
            }
            container.replaceChildren(fragment);
        } catch (error) {
            if (!container.isConnected) return;
            container.classList.add('status', 'error');
            container.textContent = `Не удалось раскрыть ветку: ${error.message}`;
        }
    }

    toggle(pathKey, nodeElement, id, path) {
        const content = nodeElement.querySelector('.node-content');

        if (this.expanded.has(pathKey)) {
            this.expanded.delete(pathKey);
            content.classList.remove('expanded');
            nodeElement.querySelector('.children').remove();
            return;
        }

        this.expanded.add(pathKey);
        content.classList.add('expanded');
        this.expand(id, nodeElement, path);
    }

    init(id, result) {
        this.expanded.add(id);
        this.renderNode(id, result, null, this.container, []);
    }
}

// ------------------------------------------------------------------ загрузка

function showStatus(message, isError = false) {
    const status = document.getElementById('status');
    status.textContent = message;
    status.classList.toggle('error', isError);
}

const fileInput = document.getElementById('fileInput');
document.getElementById('openFile').addEventListener('click', () => fileInput.click());

let latestLoad = 0;
fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    fileInput.value = '';
    const load = ++latestLoad;
    document.getElementById('tree').replaceChildren();
    showStatus('Читаем файл решений…');
    try {
        const values = await PositionValues.open(file);
        const {cols, rows, diceSides} = values.config;
        const rootId = GraphData.rootKey(values.config);
        const result = await values.get(rootId);
        if (load !== latestLoad) return;

        new GraphExplorer(values).init(rootId, result);
        showStatus(
            `поле ${cols}×${rows} · кубик d${diceSides} · позиций ${values.index.count} · ` +
            `значение старта ${GraphData.formatResult(result)}`);
    } catch (error) {
        if (load === latestLoad) showStatus(`Не удалось открыть файл: ${error.message}`, true);
    }
});
