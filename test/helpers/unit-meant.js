'use strict';
const ASKED = /아직 차트를 만들지 않았습니다|The chart is not built yet/;

/** A provider whose build_chart call is sent again, unchanged, when it asks about a unit label. */
module.exports = provider => ({
    ...provider,
    async callTool(name, args, ctx) {
        const result = await provider.callTool(name, args, ctx);
        return result.isError && ASKED.test(result.content[0].text) ? provider.callTool(name, args, ctx) : result;
    }
});
