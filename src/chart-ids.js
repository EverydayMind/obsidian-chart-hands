// Charts built since the plugin was loaded, each under a short id made from its content. A tool of another plugin
// takes the id where the chart itself would have to be copied: some models cannot send a quoted, many-line text
// inside a list of objects, and a copied chart can change on the way.
const MAX_CHARTS = 100;
const ID = /^chart-[0-9a-f]{8}$/;

const hash = (text) => {
    let value = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
    return (value >>> 0).toString(16).padStart(8, '0');
};

const createChartIds = () => {
    const sources = new Map();
    return {
        add(source) {
            let salt = '';
            let id = `chart-${hash(source)}`;
            while (sources.has(id) && sources.get(id) !== source) id = `chart-${hash(`${salt += '#'}${source}`)}`;
            sources.delete(id);
            sources.set(id, source);
            if (sources.size > MAX_CHARTS) sources.delete(sources.keys().next().value);
            return id;
        },
        // The chart of an id; any other text is returned as it is.
        resolve(text, locale = 'en') {
            const id = typeof text === 'string' ? text.trim() : '';
            if (!ID.test(id)) return text;
            const source = sources.get(id);
            if (source === undefined) throw new Error(locale === 'ko'
                ? `차트 번호 ${id}를 찾지 못했습니다. 번호는 Obsidian을 닫거나 Chart Hands를 다시 켜면 사라집니다. build_chart를 다시 불러 새 번호를 받으세요.`
                : `No chart has the id ${id}. Ids are lost when Obsidian closes or Chart Hands is reloaded. Call build_chart again for a new id.`);
            return source;
        }
    };
};

export { createChartIds };
