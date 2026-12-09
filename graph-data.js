// Ключ позиции: "доска ходящего | доска противника".
// Колонки разделены точкой, пустая клетка обозначена «*», кости отсортированы.

(function (global) {
    'use strict';

    // "12.1*|2*.**" -> { mover: [[1,2],[1]], opponent: [[2],[]], cols: 2, rows: 2 }
    function parseKey(id) {
        const [moverPart, opponentPart] = id.split('|');

        function side(part) {
            return part.split('.').map(col =>
                col.split('').filter(ch => ch !== '*').map(Number));
        }

        const mover = side(moverPart);
        return {
            mover: mover,
            opponent: side(opponentPart),
            cols: mover.length,
            rows: moverPart.split('.')[0].length
        };
    }

    // Счёт колонки: каждая кость даёт свои очки, умноженные на количество
    // таких же костей в этой колонке. Колонка 4-1-4 стоит 4*2 + 1*1 + 4*2 = 17.
    function columnScore(cells) {
        let total = 0;
        for (const value of cells) {
            let same = 0;
            for (const other of cells) if (other === value) same++;
            total += value * same;
        }
        return total;
    }

    function boardScore(board) {
        return board.reduce((sum, col) => sum + columnScore(col), 0);
    }

    function isBoardFull(board, rows) {
        return board.every(col => col.length === rows);
    }

    // Партия окончена, когда чьё-то поле заполнено целиком
    function isFinished({mover, opponent, rows}) {
        return isBoardFull(mover, rows) || isBoardFull(opponent, rows);
    }

    function isTerminal(id) {
        return isFinished(parseKey(id));
    }

    function rootKey({cols, rows}) {
        const side = Array(cols).fill('*'.repeat(rows)).join('.');
        return `${side}|${side}`;
    }

    // Как в FieldMorpher: переставляем встречные колонки вместе, ходящий первым.
    function canonicalKey(mover, opponent, rows) {
        function compareColumns(left, right) {
            const order = columnScore(right) - columnScore(left) || right.length - left.length;
            if (order) return order;
            const a = left.join('');
            const b = right.join('');
            return a < b ? -1 : Number(a > b);
        }

        const pairs = mover.map((column, i) => [column, opponent[i]]);
        pairs.sort((a, b) => compareColumns(a[0], b[0]) || compareColumns(a[1], b[1]));
        const side = i => pairs.map(pair => pair[i].join('').padEnd(rows, '*')).join('.');
        return `${side(0)}|${side(1)}`;
    }

    function childrenByRoll(id, diceSides) {
        const position = parseKey(id);
        if (isFinished(position)) return [];

        const {mover, opponent, rows, cols} = position;
        const groups = [];
        for (let roll = 1; roll <= diceSides; roll++) {
            const ids = new Set();
            for (let column = 0; column < cols; column++) {
                if (mover[column].length === rows) continue;

                const played = mover.slice();
                const nextMover = opponent.slice();
                played[column] = mover[column].concat(roll).sort((a, b) => a - b);
                nextMover[column] = opponent[column].filter(die => die !== roll);
                ids.add(canonicalKey(nextMover, played, rows));
            }
            groups.push({roll, ids: [...ids]});
        }
        return groups;
    }

    function formatResult(value) {
        const rounded = value.toFixed(6);
        return value !== 0 && Number(rounded) === 0 ? value.toExponential(5) : rounded;
    }

    // Клетка (row, col) доски — для отрисовки сеткой
    function cellAt(board, row, col) {
        const cells = board[col] || [];
        return row < cells.length ? String(cells[row]) : null;
    }

    function countValue(board, value) {
        let total = 0;
        for (const col of board) for (const cell of col) if (cell === value) total++;
        return total;
    }

    function columnKey(col) {
        return col.slice().sort((a, b) => a - b).join(',');
    }

    // Пара досок как набор колонок-пар без учёта порядка колонок.
    // Именно пар, а не двух наборов по отдельности: канонизация переставляет
    // колонки одновременно у обеих досок, поэтому колонка C одной доски всегда
    // остаётся напротив колонки C другой.
    function pairShape(first, second) {
        return first
            .map((col, i) => columnKey(col) + '/' + columnKey(second[i]))
            .sort()
            .join('|');
    }

    // Какой ход привёл из parentId в childId при выпавшем roll.
    //
    // В ребёнке ход уже перешёл к другому игроку, поэтому кость легла на доску,
    // записанную в ключе ВТОРОЙ (opponent) — это доска того, кто ходил.
    // Прямо сравнить номера колонок с родителем нельзя: канонизация могла их
    // переставить. Поэтому колонка ищется перебором — «отменяем» в ней ход и
    // смотрим, получилась ли родительская позиция.
    //
    // Отменять надо обе доски сразу: убрать положенную кость и вернуть сбитые.
    // Сколько их было, видно по разнице количеств того же номинала.
    //
    // Возвращает { col, row, wiped } или null, если ход определить не вышло.
    function findMove(parentId, childId, roll) {
        const parent = parseKey(parentId);
        const child = parseKey(childId);
        const die = Number(roll);

        const target = pairShape(parent.mover, parent.opponent);
        const removed = countValue(parent.opponent, die) - countValue(child.mover, die);
        if (removed < 0) return null;

        const candidates = [];
        for (let col = 0; col < child.opponent.length; col++) {
            const cells = child.opponent[col];
            const row = cells.indexOf(die);
            if (row === -1) continue;
            if (child.mover[col].length + removed > child.rows) continue;

            // доска сходившего без только что положенной кости
            const placedBack = cells.slice();
            placedBack.splice(row, 1);
            const undoneMover = child.opponent.map((c, i) => (i === col ? placedBack : c));

            // доска противника со сбитыми костями обратно на месте
            const wipedBack = child.mover[col].concat(Array(removed).fill(die));
            const undoneOpponent = child.mover.map((c, i) => (i === col ? wipedBack : c));

            if (pairShape(undoneMover, undoneOpponent) === target) {
                candidates.push({ col: col, row: row });
            }
        }

        // Ноль кандидатов = ключи не связаны этим ходом, подсвечивать нечего.
        // Несколько = колонки неразличимы, любая одинаково верна.
        if (candidates.length === 0) return null;

        return {
            col: candidates[0].col,
            row: candidates[0].row,
            wiped: removed > 0
        };
    }

    // Готовое описание позиции для отрисовки: обе доски сеткой, счёт и пометки
    // клеток. Здесь же решается, на какую доску попадают подсветки:
    //
    //   * кость легла на доску того, кто ХОДИЛ — в ключе она записана второй
    //     (opponent), потому что в этой позиции ход уже перешёл к другому;
    //   * сбили кости у того, кто ходит СЕЙЧАС (mover), в той же колонке.
    //     Показать сами сбитые кости нельзя, их уже нет, поэтому помечаются
    //     опустевшие клетки колонки.
    //
    // parentId и roll не обязательны — без них подсветок просто не будет.
    function annotateBoards(id, parentId, roll) {
        const pos = parseKey(id);
        const move = parentId ? findMove(parentId, id, roll) : null;

        function grid(board, isMoverBoard) {
            const rows = [];
            for (let row = 0; row < pos.rows; row++) {
                const line = [];
                for (let col = 0; col < pos.cols; col++) {
                    const value = cellAt(board, row, col);
                    line.push({
                        value: value,
                        placed: !!move && !isMoverBoard &&
                            col === move.col && row === move.row,
                        wiped: !!move && move.wiped && isMoverBoard &&
                            col === move.col && value === null
                    });
                }
                rows.push(line);
            }
            return rows;
        }

        return {
            cols: pos.cols,
            rows: pos.rows,
            move: move,
            mover: {
                board: pos.mover,
                score: boardScore(pos.mover),
                grid: grid(pos.mover, true)
            },
            opponent: {
                board: pos.opponent,
                score: boardScore(pos.opponent),
                grid: grid(pos.opponent, false)
            }
        };
    }

    // Доски, разложенные по игрокам, а не по очереди хода: первый игрок всегда
    // первым в списке, независимо от того, чей сейчас ход.
    //
    // Из одного ключа это не выводится: в нём первой записана доска ХОДЯЩЕГО,
    // а номер игрока убран (иначе состояний было бы вдвое больше). Зато чья
    // очередь, однозначно даёт глубина в дереве: ходы чередуются, значит на
    // глубине 0, 2, 4... ходит первый игрок.
    //
    // Из-за того же слияния по цвету одна и та же позиция может встретиться и
    // на чётной, и на нечётной глубине — тогда наверху окажутся разные доски.
    // Внутри одной ветки от корня раскладка согласована.
    function byPlayer(position, depth) {
        const firstMoves = depth % 2 === 0;
        return [
            { number: 1, moves: firstMoves, side: firstMoves ? position.mover : position.opponent },
            { number: 2, moves: !firstMoves, side: firstMoves ? position.opponent : position.mover }
        ];
    }

    global.GraphData = {
        parseKey,
        isTerminal,
        rootKey,
        childrenByRoll,
        formatResult,
        annotateBoards,
        byPlayer
    };
})(window);
