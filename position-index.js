// Порядок позиций должен совпадать с knuclebones_utils.position_index (версия 1).
(function (global) {
    'use strict';

    function countOccurrences(values) {
        const counts = new Map();
        for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
        return counts;
    }

    function sum(values) {
        return values.reduce((total, value) => total + value, 0);
    }

    function compareTuples(left, right, compare = (a, b) => a - b) {
        for (let i = 0; i < Math.min(left.length, right.length); i++) {
            const order = compare(left[i], right[i]);
            if (order) return order;
        }
        return left.length - right.length;
    }

    function comparePairs(left, right) {
        return compareTuples(left[0], right[0]) || compareTuples(left[1], right[1]);
    }

    // Форма колонки хранит кратности костей без их номиналов.
    function pairMoves([mover, opponent], {rows, diceSides}) {
        if (sum(mover) === rows) return [];

        const moves = [];
        for (let i = 0; i < mover.length; i++) {
            if (i && mover[i] === mover[i - 1]) continue;
            const increased = mover.slice();
            increased[i]++;
            moves.push([opponent, increased.sort((a, b) => a - b)]);
        }

        const newFace = [1, ...mover];
        for (let i = 0; i < opponent.length; i++) {
            if (i && opponent[i] === opponent[i - 1]) continue;
            moves.push([opponent.slice(0, i).concat(opponent.slice(i + 1)), newFace]);
        }
        if (mover.length + opponent.length < diceSides) moves.push([opponent, newFace]);
        return moves;
    }

    const countMismatch = 'Число позиций в файле не соответствует настройкам поля.';

    function reachableShapes(config, expectedCount) {
        // Можно по очереди сделать по одному ходу в каждую ещё пустую пару колонок.
        if (expectedCount <= BigInt(config.cols)) throw new Error(countMismatch);

        const root = Array(config.cols).fill([[], []]);
        const seen = new Map([[JSON.stringify(root), root]]);
        const pending = [root];
        const movesByPair = new Map();
        while (pending.length) {
            const shape = pending.pop();
            // Закончивший партию игрок в дочерней позиции записан вторым.
            if (shape.every(([, opponent]) => sum(opponent) === config.rows)) continue;

            const swapped = shape.map(([mover, opponent]) => [opponent, mover]);
            for (let col = 0; col < shape.length; col++) {
                const pair = shape[col];
                if (col && comparePairs(pair, shape[col - 1]) === 0) continue;

                const pairKey = JSON.stringify(pair);
                if (!movesByPair.has(pairKey)) movesByPair.set(pairKey, pairMoves(pair, config));
                for (const movedPair of movesByPair.get(pairKey)) {
                    const child = swapped.slice();
                    child[col] = movedPair;
                    child.sort(comparePairs);
                    const key = JSON.stringify(child);
                    if (seen.has(key)) continue;

                    if (BigInt(seen.size) >= expectedCount) throw new Error(countMismatch);
                    seen.set(key, child);
                    pending.push(child);
                }
            }
        }
        return [...seen.values()].sort((a, b) => compareTuples(a, b, comparePairs));
    }

    function factorial(n) {
        let result = 1n;
        for (let i = 2; i <= n; i++) result *= BigInt(i);
        return result;
    }

    function choose(n, k) {
        const size = BigInt(k);
        if (size > n) return 0n;

        const terms = size < n - size ? size : n - size;
        let result = 1n;
        for (let i = 1n; i <= terms; i++) result = result * (n - terms + i) / i;
        return result;
    }

    function variantCount(pair, sides) {
        const usedFaces = pair[0].length + pair[1].length;
        let variants = factorial(sides) / factorial(sides - usedFaces);
        for (const column of pair) {
            for (const repeats of countOccurrences(column).values()) {
                variants /= factorial(repeats);
            }
        }
        return variants;
    }

    // Ранг перестановки номиналов по знаковым кратностям: свои со знаком плюс,
    // чужие со знаком минус, отсутствующие равны нулю.
    function variantRank(faces, count) {
        const remaining = countOccurrences(faces);
        let rank = 0n;
        for (let i = 0; i < faces.length; i++) {
            const face = faces[i];
            const slots = BigInt(faces.length - i);
            let earlier = 0;
            for (const [candidate, copies] of remaining) {
                if (candidate < face) earlier += copies;
            }
            rank += count * BigInt(earlier) / slots;
            count = count * BigInt(remaining.get(face)) / slots;
            remaining.set(face, remaining.get(face) - 1);
        }
        return rank;
    }

    class PositionIndex {
        constructor(config, expectedCount) {
            this.config = config;
            this.offsets = new Map();
            this.variants = new Map();

            // Каждой достижимой форме отведён блок всех её конкретных позиций.
            let offset = 0n;
            for (const shape of reachableShapes(config, expectedCount)) {
                this.offsets.set(JSON.stringify(shape), offset);
                const keys = shape.map(pair => {
                    const key = JSON.stringify(pair);
                    if (!this.variants.has(key)) {
                        this.variants.set(key, variantCount(pair, config.diceSides));
                    }
                    return key;
                });
                let blockSize = 1n;
                for (const [key, copies] of countOccurrences(keys)) {
                    blockSize *= choose(this.variants.get(key) + BigInt(copies) - 1n, copies);
                }
                offset += blockSize;
                if (offset > expectedCount) throw new Error(countMismatch);
            }
            if (offset !== expectedCount) throw new Error(countMismatch);
            this.count = offset;
        }

        indexOf({cols, rows, mover, opponent}) {
            if (cols !== this.config.cols || rows !== this.config.rows || opponent.length !== cols) {
                return null;
            }

            const sides = this.config.diceSides;
            const invalidDie = die => !Number.isInteger(die) || die < 1 || die > sides;
            const pairs = [];
            for (let col = 0; col < cols; col++) {
                if (mover[col].some(invalidDie) || opponent[col].some(invalidDie)) return null;

                const own = countOccurrences(mover[col]);
                const other = countOccurrences(opponent[col]);
                if ([...own.keys()].some(die => other.has(die))) return null;

                const pair = [
                    [...own.values()].sort((a, b) => a - b),
                    [...other.values()].sort((a, b) => a - b)
                ];
                const key = JSON.stringify(pair);
                const variants = this.variants.get(key);
                if (variants === undefined) return null;

                const faces = Array.from({length: sides}, (_, i) =>
                    (own.get(i + 1) ?? 0) - (other.get(i + 1) ?? 0));
                pairs.push({pair, key, rank: variantRank(faces, variants)});
            }

            pairs.sort((a, b) => comparePairs(a.pair, b.pair) || Number(a.rank - b.rank));
            const shape = pairs.map(entry => entry.pair);
            let offset = this.offsets.get(JSON.stringify(shape));
            if (offset === undefined) return null;

            // Симметричные колонки одной формы считаются как сочетания с повторениями.
            const groups = new Map();
            for (const {key, rank} of pairs) {
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(rank);
            }
            let stride = 1n;
            for (const [key, ranks] of groups) {
                for (let i = 0; i < ranks.length; i++) {
                    offset += stride * choose(ranks[i] + BigInt(i), i + 1);
                }
                stride *= choose(this.variants.get(key) + BigInt(ranks.length) - 1n, ranks.length);
            }
            return offset;
        }
    }

    PositionIndex.version = 1;
    global.PositionIndex = PositionIndex;
})(window);
