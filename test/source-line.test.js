import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chartBlock } = require('./helpers/chart-block');
const { loadHarness } = require('./helpers/locale-harness');
const code = require('./helpers/build-plugin')();

function makeProvider(files, locale) {
    const entries = Object.keys(files).map(path => ({ path, extension: path.split('.').at(-1) }));
    return loadHarness(code, locale).exports.createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: {
            vault: {
                getAbstractFileByPath: path => entries.find(entry => entry.path === path) ?? null,
                getFiles: () => entries,
                cachedRead: async file => files[file.path]
            }
        }
    }, locale, { now: () => new Date(2026, 10, 23) });
}

function staticCaption(result) {
    assert.equal(result.isError, undefined, result.content?.[0]?.text);
    const block = result.structuredContent.staticBlock;
    assert.ok(block, 'expected staticBlock');
    const lines = block.split('\n');
    assert.equal(lines[0], '```chart-hands-static');
    return JSON.parse(lines[1]).caption;
}

function commentLine(result) {
    assert.equal(result.isError, undefined, result.content?.[0]?.text);
    return chartBlock(result).split('\n')[1];
}

const RAW_CSV = [
    '국가,연월,품목코드,품목,의존도',
    '중국,2026-01,8542,메모리반도체,80',
    '미국,2026-05,8501,메모리모듈,70',
    '일본,2026-10,8486,장비,60',
    '대만,2026-1,8512,메모리칩,75',
    '독일,2026.10,8520,소재,55',
    '한국,2026/10,8530,웨이퍼,65'
].join('\n');

test('condition phrases in source caption cover every operator, year-month prefix, range and order in ko and en', async () => {
    const files = { '통계.csv': RAW_CSV };
    const cases = [
        [
            [{ column: '국가', op: 'eq', value: '중국' }],
            '자료: 통계.csv · 1행 · 조건 국가 중국',
            'Source: 통계.csv · 1 rows · filter 국가 중국'
        ],
        [
            [{ column: '국가', op: 'ne', value: '중국' }],
            '자료: 통계.csv · 5행 · 조건 국가 중국 제외',
            'Source: 통계.csv · 5 rows · filter 국가 not 중국'
        ],
        [
            [{ column: '의존도', op: 'gt', value: '70' }],
            '자료: 통계.csv · 2행 · 조건 의존도 70 초과',
            'Source: 통계.csv · 2 rows · filter 의존도 > 70'
        ],
        [
            [{ column: '의존도', op: 'gte', value: '70' }],
            '자료: 통계.csv · 3행 · 조건 의존도 70 이상',
            'Source: 통계.csv · 3 rows · filter 의존도 ≥ 70'
        ],
        [
            [{ column: '의존도', op: 'lt', value: '70' }],
            '자료: 통계.csv · 3행 · 조건 의존도 70 미만',
            'Source: 통계.csv · 3 rows · filter 의존도 < 70'
        ],
        [
            [{ column: '의존도', op: 'lte', value: '70' }],
            '자료: 통계.csv · 4행 · 조건 의존도 70 이하',
            'Source: 통계.csv · 4 rows · filter 의존도 ≤ 70'
        ],
        [
            [{ column: '연월', op: 'prefix', value: '2026' }],
            '자료: 통계.csv · 6행 · 조건 연월 2026',
            'Source: 통계.csv · 6 rows · filter 연월 2026'
        ],
        [
            [{ column: '연월', op: 'prefix', value: '2026-1' }],
            '자료: 통계.csv · 2행 · 조건 연월 2026-1',
            'Source: 통계.csv · 2 rows · filter 연월 2026-1'
        ],
        [
            [{ column: '연월', op: 'prefix', value: '2026-10' }],
            '자료: 통계.csv · 1행 · 조건 연월 2026-10',
            'Source: 통계.csv · 1 rows · filter 연월 2026-10'
        ],
        [
            [{ column: '연월', op: 'prefix', value: '2026.10' }],
            '자료: 통계.csv · 1행 · 조건 연월 2026.10',
            'Source: 통계.csv · 1 rows · filter 연월 2026.10'
        ],
        [
            [{ column: '연월', op: 'prefix', value: '2026/10' }],
            '자료: 통계.csv · 1행 · 조건 연월 2026/10',
            'Source: 통계.csv · 1 rows · filter 연월 2026/10'
        ],
        [
            [{ column: '품목코드', op: 'prefix', value: '85' }],
            '자료: 통계.csv · 5행 · 조건 품목코드 앞부분 85',
            'Source: 통계.csv · 5 rows · filter 품목코드 starting with 85'
        ],
        [
            [{ column: '품목코드', op: 'prefix', value: '8542' }],
            '자료: 통계.csv · 1행 · 조건 품목코드 앞부분 8542',
            'Source: 통계.csv · 1 rows · filter 품목코드 starting with 8542'
        ],
        [
            [{ column: '품목', op: 'contains', value: '메모리' }],
            '자료: 통계.csv · 3행 · 조건 품목에 메모리 포함',
            'Source: 통계.csv · 3 rows · filter 품목 containing 메모리'
        ],
        [
            [{ column: '연월', op: 'gte', value: '2026-01' }, { column: '연월', op: 'lte', value: '2026-10' }],
            '자료: 통계.csv · 4행 · 조건 연월 2026-01~2026-10',
            'Source: 통계.csv · 4 rows · filter 연월 2026-01 to 2026-10'
        ],
        [
            [{ column: '국가', op: 'eq', value: '중국' }, { column: '의존도', op: 'gt', value: '70' }],
            '자료: 통계.csv · 1행 · 조건 국가 중국, 의존도 70 초과',
            'Source: 통계.csv · 1 rows · filter 국가 중국, 의존도 > 70'
        ],
        [
            [
                { column: '품목코드', op: 'prefix', value: '85' },
                { column: '연월', op: 'lte', value: '2026-10' },
                { column: '품목', op: 'contains', value: '메모리' },
                { column: '연월', op: 'gte', value: '2026-01' }
            ],
            '자료: 통계.csv · 3행 · 조건 품목코드 앞부분 85, 연월 2026-01~2026-10, 품목에 메모리 포함',
            'Source: 통계.csv · 3 rows · filter 품목코드 starting with 85, 연월 2026-01 to 2026-10, 품목 containing 메모리'
        ],
        [
            [{ column: '의존도', op: 'gte', value: '60' }, { column: '의존도', op: 'gte', value: '70' }],
            '자료: 통계.csv · 3행 · 조건 의존도 60 이상, 의존도 70 이상',
            'Source: 통계.csv · 3 rows · filter 의존도 ≥ 60, 의존도 ≥ 70'
        ],
        [
            [
                { column: '의존도', op: 'gte', value: '50' },
                { column: '의존도', op: 'lte', value: '80' },
                { column: '의존도', op: 'gt', value: '60' }
            ],
            '자료: 통계.csv · 4행 · 조건 의존도 50 이상, 의존도 80 이하, 의존도 60 초과',
            'Source: 통계.csv · 4 rows · filter 의존도 ≥ 50, 의존도 ≤ 80, 의존도 > 60'
        ]
    ];
    for (const [filter, koExpected, enExpected] of cases) {
        for (const [locale, expected] of [['ko', koExpected], ['en', enExpected]]) {
            const p = makeProvider(files, locale);
            const result = await p.callTool('build_chart', {
                type: 'bar',
                style: 'report',
                source: { path: '통계.csv', labels: '국가', filter },
                series: [{ column: '의존도' }]
            });
            assert.equal(staticCaption(result), expected, `${locale} ${JSON.stringify(filter)}`);
            assert.ok(result.structuredContent.reportSnippet.endsWith(`\n\n${expected}`));
        }
    }
});

test('analysis phrases cover every analysis family, function word, summary width rule, heatmap and part order', async () => {
    const files = {
        '수출.csv': [
            '국가,연월,수출',
            '중국,2025-01,100',
            '중국,2025-05,120',
            '중국,2026-01,130',
            '미국,2025-01,80',
            '미국,2026-01,90'
        ].join('\n'),
        '실적.csv': [
            '부서,실적,계획',
            '영업,120,100',
            '개발,90,100'
        ].join('\n'),
        '광역.csv': [
            '연월,중국,미국,대만',
            '2025,100,80,60',
            '2026,120,90,70'
        ].join('\n'),
        '설문.csv': [
            '구분,A,B,C',
            '기업,4,5,3',
            '전문가,5,3,4'
        ].join('\n'),
        '긴열.csv': [
            '구분,Q1_핵심광물수출통제영향,Q1_특수가스수급불안정,Q1_미국품목관세부담도,Q1_장비기술수출통제영향',
            '기업,4,5,3,2',
            '전문가,5,3,4,4'
        ].join('\n'),
        '재고.csv': [
            '주차,품목,재고일수',
            '2026-W01,메모리,12',
            '2026-W01,장비,20',
            '2026-W02,메모리,15',
            '2026-W02,장비,18'
        ].join('\n')
    };
    const cases = [
        [
            'aggregate sum',
            { type: 'bar', style: 'report', source: { path: '수출.csv', analysis: { type: 'aggregate', columns: ['국가', '수출'], function: 'sum' } }, series: [{ column: 'value' }] },
            '자료: 수출.csv · 5행 · 국가별 수출 합계',
            'Source: 수출.csv · 5 rows · sum of 수출 by 국가'
        ],
        [
            'aggregate count',
            { type: 'bar', style: 'report', source: { path: '수출.csv', analysis: { type: 'aggregate', columns: ['국가'], function: 'count' } }, series: [{ column: 'value' }] },
            '자료: 수출.csv · 5행 · 국가별 건수',
            'Source: 수출.csv · 5 rows · count by 국가'
        ],
        [
            'aggregate min',
            { type: 'bar', style: 'report', source: { path: '수출.csv', analysis: { type: 'aggregate', columns: ['국가', '수출'], function: 'min' } }, series: [{ column: 'value' }] },
            '자료: 수출.csv · 5행 · 국가별 수출 최솟값',
            'Source: 수출.csv · 5 rows · minimum of 수출 by 국가'
        ],
        [
            'aggregate max',
            { type: 'bar', style: 'report', source: { path: '수출.csv', analysis: { type: 'aggregate', columns: ['국가', '수출'], function: 'max' } }, series: [{ column: 'value' }] },
            '자료: 수출.csv · 5행 · 국가별 수출 최댓값',
            'Source: 수출.csv · 5 rows · maximum of 수출 by 국가'
        ],
        [
            'aggregate median with filter (condition before analysis)',
            { type: 'bar', style: 'report', source: { path: '수출.csv', analysis: { type: 'aggregate', columns: ['국가', '수출'], function: 'median', filter: [{ column: '연월', op: 'prefix', value: '2025' }] } }, series: [{ column: 'value' }] },
            '자료: 수출.csv · 3행 · 조건 연월 2025 · 국가별 수출 중앙값',
            'Source: 수출.csv · 3 rows · filter 연월 2025 · median of 수출 by 국가'
        ],
        [
            'compare period',
            { type: 'bar', style: 'report', source: { path: '수출.csv', analysis: { type: 'compare', columns: ['국가', '수출'], function: 'sum', period: { column: '연월', base: '2025-01~10', target: '2026-01~10' } } }, series: [{ column: 'difference' }] },
            '자료: 수출.csv · 5행 · 국가별 수출 합계 2025-01~10→2026-01~10',
            'Source: 수출.csv · 5 rows · sum of 수출 by 국가 2025-01~10→2026-01~10'
        ],
        [
            'compare period wide',
            { type: 'bar', style: 'report', source: { path: '광역.csv', analysis: { type: 'compare', columns: ['중국', '미국', '대만'], function: 'sum', period: { column: '연월', base: '2025', target: '2026' } } }, series: [{ column: 'difference' }] },
            '자료: 광역.csv · 2행 · 중국·미국·대만 합계 2025→2026',
            'Source: 광역.csv · 2 rows · sum of 중국, 미국, 대만 2025→2026'
        ],
        [
            'compare reference',
            { type: 'bar', style: 'report', source: { path: '실적.csv', analysis: { type: 'compare', columns: ['부서', '실적', '계획'], function: 'sum' } }, series: [{ column: 'ratio' }] },
            '자료: 실적.csv · 2행 · 부서별 실적·계획 합계',
            'Source: 실적.csv · 2 rows · sum of 실적 and 계획 by 부서'
        ],
        [
            'summary named',
            { type: 'bar', style: 'report', source: { path: '설문.csv', analysis: { type: 'summary', columns: ['A', 'B', 'C'], function: 'mean' } }, series: [{ column: 'value' }] },
            '자료: 설문.csv · A·B·C 평균',
            'Source: 설문.csv · mean of A, B, C'
        ],
        [
            'summary counted (>96 units)',
            { type: 'bar', style: 'report', source: { path: '긴열.csv', analysis: { type: 'summary', columns: ['Q1_핵심광물수출통제영향', 'Q1_특수가스수급불안정', 'Q1_미국품목관세부담도', 'Q1_장비기술수출통제영향'], function: 'mean' } }, series: [{ column: 'value' }] },
            '자료: 긴열.csv · 4개 열 평균',
            'Source: 긴열.csv · mean of 4 columns'
        ],
        [
            'summary with by and filter (analysis before condition)',
            { type: 'bar', style: 'report', source: { path: '설문.csv', analysis: { type: 'summary', columns: ['A', 'B'], by: '구분', function: 'mean', filter: [{ column: '구분', op: 'ne', value: '기타' }] } }, series: [{ column: 'value' }] },
            '자료: 설문.csv · 구분별 A·B 평균 · 조건 구분 기타 제외',
            'Source: 설문.csv · mean of A, B by 구분 · filter 구분 not 기타'
        ],
        [
            'pivot mean heatmap',
            { type: 'heatmap', style: 'report', source: { path: '재고.csv', analysis: { type: 'pivot', columns: ['주차', '품목', '재고일수'], function: 'mean' } }, series: [{ column: 'value' }] },
            '자료: 재고.csv · 주차·품목별 재고일수 평균',
            'Source: 재고.csv · mean of 재고일수 by 주차 and 품목'
        ],
        [
            'pivot count with filter (analysis before condition)',
            { type: 'bar', style: 'report', source: { path: '재고.csv', analysis: { type: 'pivot', columns: ['주차', '품목'], function: 'count', filter: [{ column: '주차', op: 'prefix', value: '2026' }] } }, series: [{ column: 'share' }] },
            '자료: 재고.csv · 주차·품목별 건수 · 조건 주차 2026',
            'Source: 재고.csv · count by 주차 and 품목 · filter 주차 2026'
        ]
    ];
    for (const [label, args, koExpected, enExpected] of cases) {
        for (const [locale, expected] of [['ko', koExpected], ['en', enExpected]]) {
            const p = makeProvider(files, locale);
            const result = await p.callTool('build_chart', args);
            assert.equal(staticCaption(result), expected, `${label} (${locale})`);
            assert.ok(result.structuredContent.reportSnippet.endsWith(`\n\n${expected}`), `${label} snippet (${locale})`);
        }
    }
});

test('joined sources format captions with readable words while keeping provenance comments unchanged', async () => {
    const files = {
        '좌.csv': '연월,국가,수출\n2026-01,중국,100\n2026-02,미국,80',
        '우.csv': '연월,의존도\n2026-01,80\n2026-02,60',
        '재고.csv': '주차,품목,재고일수\n2026-W01,메모리,12\n2026-W02,장비,18'
    };
    for (const [locale, rawCaption, rawComment, aggCaption] of [
        [
            'ko',
            '자료: 좌.csv + 우.csv(연월 기준) · 1행 · 조건 연월 2026, 의존도 70 초과',
            '# chart-hands source: 좌.csv + 우.csv(연월 기준) · 1행 · built 2026-11-23 · 조건 연월 prefix 2026; 의존도 gt 70',
            '자료: 좌.csv + 우.csv(연월 기준) · 1행 · 국가별 수출 합계 · 조건 의존도 70 이상'
        ],
        [
            'en',
            'Source: 좌.csv + 우.csv (by 연월) · 1 rows · filter 연월 2026, 의존도 > 70',
            '# chart-hands source: 좌.csv + 우.csv (by 연월) · 1 rows · built 2026-11-23 · filter 연월 prefix 2026; 의존도 gt 70',
            'Source: 좌.csv + 우.csv (by 연월) · 1 rows · sum of 수출 by 국가 · filter 의존도 ≥ 70'
        ]
    ]) {
        const p = makeProvider(files, locale);
        const joinedRaw = await p.callTool('build_chart', {
            type: 'bar',
            style: 'report',
            source: {
                path: '좌.csv',
                labels: '국가',
                join: { path: '우.csv', on: '연월' },
                filter: [
                    { column: '연월', op: 'prefix', value: '2026' },
                    { column: '의존도', op: 'gt', value: '70' }
                ]
            },
            series: [{ column: '수출' }]
        });
        assert.equal(staticCaption(joinedRaw), rawCaption, `joined raw caption (${locale})`);
        assert.equal(commentLine(joinedRaw), rawComment, `joined raw comment (${locale})`);

        const joinedAgg = await p.callTool('build_chart', {
            type: 'bar',
            style: 'report',
            source: {
                path: '좌.csv',
                join: { path: '우.csv', on: '연월' },
                analysis: {
                    type: 'aggregate',
                    columns: ['국가', '수출'],
                    function: 'sum',
                    filter: [{ column: '의존도', op: 'gte', value: '70' }]
                }
            },
            series: [{ column: 'value' }]
        });
        assert.equal(staticCaption(joinedAgg), aggCaption, `joined agg caption (${locale})`);
        assert.match(commentLine(joinedAgg), /analysis aggregate 국가 수출 sum.*의존도 gte 70/);
    }

    const p = makeProvider(files, 'ko');
    const filtered = await p.callTool('build_chart', {
        type: 'bar',
        style: 'report',
        source: { path: '좌.csv', labels: '국가', filter: [{ column: '연월', op: 'prefix', value: '2026' }] },
        series: [{ column: '수출' }]
    });
    assert.equal(commentLine(filtered), '# chart-hands source: 좌.csv · rows 2 of 2 · filter 연월 prefix 2026 · built 2026-11-23');

    const pivoted = await p.callTool('build_chart', {
        type: 'heatmap',
        style: 'report',
        source: { path: '재고.csv', analysis: { type: 'pivot', columns: ['주차', '품목', '재고일수'], function: 'mean' } },
        series: [{ column: 'value' }]
    });
    assert.equal(commentLine(pivoted), '# chart-hands source: 재고.csv · rows 2 of 2 · analysis pivot 주차 품목 재고일수 mean · built 2026-11-23');

    const custom = await p.callTool('build_chart', {
        type: 'bar',
        style: 'report',
        caption: '통계청 2026',
        source: { path: '좌.csv', labels: '국가', filter: [{ column: '연월', op: 'prefix', value: '2026' }] },
        series: [{ column: '수출' }]
    });
    assert.equal(staticCaption(custom), '통계청 2026');
});
