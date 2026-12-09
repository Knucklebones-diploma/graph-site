(function (global) {
    'use strict';

    const headerSize = 32;

    class PositionValues {
        static async open(file) {
            // <8sHHIIBB2xQ: сигнатура, версии, поле, кубик, размер числа, число позиций.
            const header = await file.slice(0, headerSize).arrayBuffer();
            if (header.byteLength !== headerSize) throw new Error('Неполный заголовок файла.');
            const magic = new TextDecoder().decode(new Uint8Array(header, 0, 8));
            if (magic !== 'KBVALUES') throw new Error('Это не файл решений KBVALUES.');

            const view = new DataView(header);
            if (view.getUint16(8, true) !== 1 || view.getUint16(10, true) !== PositionIndex.version) {
                throw new Error('Неподдерживаемая версия формата или индекса позиций.');
            }

            const config = {
                cols: view.getUint32(12, true),
                rows: view.getUint32(16, true),
                diceSides: view.getUint8(20)
            };
            if (!config.cols || !config.rows || config.diceSides < 1 || config.diceSides > 6) {
                throw new Error('Некорректные настройки поля или кубика в заголовке.');
            }

            const itemSize = view.getUint8(21);
            const count = view.getBigUint64(24, true);
            if ((itemSize !== 4 && itemSize !== 8) || !count || !Number.isSafeInteger(file.size) ||
                BigInt(file.size) !== BigInt(headerSize) + count * BigInt(itemSize)) {
                throw new Error('Размер файла не соответствует заголовку.');
            }

            return new PositionValues(file, config, itemSize, new PositionIndex(config, count));
        }

        constructor(file, config, itemSize, index) {
            this.file = file;
            this.config = config;
            this.itemSize = itemSize;
            this.index = index;
        }

        async get(id) {
            const index = this.index.indexOf(GraphData.parseKey(id));
            if (index === null) throw new Error(`Позиция ${id} отсутствует в индексе.`);

            const offset = headerSize + Number(index * BigInt(this.itemSize));
            const bytes = await this.file.slice(offset, offset + this.itemSize).arrayBuffer();
            if (bytes.byteLength !== this.itemSize) throw new Error('Не удалось прочитать оценку.');
            const view = new DataView(bytes);
            const value = this.itemSize === 4 ? view.getFloat32(0, true) : view.getFloat64(0, true);
            if (!(value >= -1 && value <= 1)) {
                throw new Error(`Некорректная оценка позиции ${id}.`);
            }
            return value;
        }
    }

    global.PositionValues = PositionValues;
})(window);
