# Chart Hands

노트에 짧은 `plotly` 코드 블록을 적으면 [Plotly](https://plotly.com/javascript/) 차트로 그려 주는 옵시디언 플러그인입니다. JavaScript는 몰라도 됩니다. 차트에 마우스를 올리면 값이 보이고, 끌어서 확대할 수 있습니다. 차트는 노트 폭에 맞춰지고, PDF로 내보낼 때는 페이지 폭에 맞춰집니다.

LLM 에이전트가 차트 블록을 노트에 쓰기 전에 만들고 검사할 수 있는 도구("손")도 제공합니다. [Verbex](https://github.com/EverydayMind/obsidian-verbex)와 함께 쓰면 보고서용 차트를 한국어나 영어로 평소 말처럼 요청할 수 있고, 차트의 숫자는 모두 도구가 계산해 자료까지 거슬러 확인할 수 있습니다([Verbex와 함께 쓰면](#verbex와-함께-쓰면)). 에이전트 없이도 플러그인은 똑같이 동작합니다.

Dmitriy Shulha의 [obsidian-plotly](https://github.com/Dmitriy-Shulha/obsidian-plotly)(MIT)를 바탕으로 Plotly.js 4, D3 7로 올리고, 폭 맞춤·PDF 내보내기 지원·에이전트 도구를 더했습니다. 데스크톱과 모바일에서 모두 동작합니다.

**목차:** [빠르게 시작하기](#빠르게-시작하기) · [Verbex와 함께 쓰면](#verbex와-함께-쓰면) · [plotly 블록 쓰는 법](#plotly-블록-쓰는-법) · [plotly.com 예제 가져오기](#plotlycom-예제-가져오기) · [노트 데이터로 그리기 (DataviewJS)](#노트-데이터로-그리기-dataviewjs) · [차트가 안 보일 때](#차트가-안-보일-때) · [설정](#설정) · [예제](#예제) · [보고서용 차트](#보고서용-차트) · [노트 속 표를 자료로](#노트-속-표를-자료로) · [LLM 에이전트용 도구](#llm-에이전트용-도구) · [설치](#설치)

## 빠르게 시작하기

1. Chart Hands를 설치하고 켭니다([설치](#설치) 참고).
2. 노트를 열고 `Ctrl+P`(macOS는 `Cmd+P`)로 명령 팔레트를 열어 **Chart Hands: New Plotly chart**를 실행합니다. 아래 블록을 직접 붙여 넣어도 됩니다.

   ````
   ```plotly
   data:
     - x: [0, 1, 2]
       y: [0, 1, 0]
   ```
   ````

3. 실시간 미리보기에서는 커서를 블록 밖으로 옮기고, 아니면 읽기 보기로 바꾸면 선 그래프가 나타납니다. Plotly는 첫 차트를 그릴 때 불러오기 때문에 처음에는 조금 걸립니다. 그동안 "loading Plotly and D3…" 알림이 보입니다.

다음으로 제목과 축 이름이 있는 막대 그래프를 그려 봅니다.

````
```plotly
data:
  - type: bar
    x: ["월", "화", "수", "목", "금"]
    y: [3, 5, 2, 6, 4]
layout:
  title: {text: "집중한 시간"}
  xaxis: {title: {text: "요일"}}
  yaxis: {title: {text: "시간"}}
```
````

`type: bar`를 `type: scatter`로 바꾸면 선 그래프가 됩니다. 여기까지 되면 [예제](#예제)에서 원하는 차트를 복사해 숫자만 내 데이터로 바꿔 쓰면 됩니다.

## Verbex와 함께 쓰면

Chart Hands는 혼자서도 쓸 수 있지만, 에이전트 도구는 에이전트가 쓰도록 만들었습니다. 옵시디언용 AI 에이전트 [Verbex](https://github.com/EverydayMind/obsidian-verbex)와 함께 쓰면 필요한 차트를 평소 말로 요청하고, 검사를 거친 차트를 노트에 받습니다. 차트의 숫자는 모두 자료까지 거슬러 확인할 수 있습니다. 계산은 도구가 하고 모델은 하지 않습니다.

### 평소 말로 요청합니다

차트 유형 이름이나 YAML을 몰라도 됩니다. Verbex가 Chart Hands 도구를 대신 부릅니다.

| 이렇게 요청하면 | 이렇게 처리됩니다 |
| --- | --- |
| "`40 통계/반도체_인력수급_2026.csv`로 직무별 수요 대비 공급을 비교해서 노트로 저장해 줘." | `eda_profile`이 열과 단위를 읽고, `suggest_chart`가 묶음 막대를 고르고, `build_chart`가 블록을 만들어 검사합니다. Verbex는 변경을 승인받은 뒤 노트에 씁니다. |
| "품목별 최대국 비중을 보고서용 차트로 그리고 목표 50%를 기준선으로 표시해 줘." | `suggest_chart`가 문장에서 목표 50%를 읽습니다. `build_chart`가 점선 목표선을 긋고 목표를 넘는 항목을 강조하며 값에 `%`를 붙입니다. |
| "반도체 월별 수출 추이를 결재용 차트로 만들어 줘." | `report` 양식의 선 차트를 만들고, 첫 달과 마지막 달, 그 사이 변화로 제목 초안을 씁니다. |
| "이 노트의 표로 2025년과 2026년 부서별 실적을 비교해 줘. 전년 대비 감소가 가장 큰 세 곳을 강조한 보고서용 차트를 이 노트 아래에 넣어 줘." | 노트 속 Markdown 표를 바로 읽습니다. `eda_analyze`가 부서별 증감을 계산하고, `build_chart`가 그 결과로 차트를 그리면서 감소가 가장 큰 세 곳을 강조합니다. |
| "국가별 수출을 2026년 1~10월과 작년 같은 기간으로 비교하고 비중도 보여 줘." | `compare` 한 번으로 두 기간을 더하고 국가마다 증감, 증감률, 비중을 냅니다. `build_chart`가 그 결과를 차트로 그립니다. |
| "DRAM 가격과 메모리 수출액을 CSV 두 개에서 가져와 한 차트에 그려 줘." | 두 파일의 행을 달로 맞춥니다. 짝이 없는 달은 답에 적습니다. |
| "2026년 1~10월 누계 기준 국가별 수출 비중을 도넛 차트로 만들어 줘." | 국가별 열을 `summary`가 그 기간에 대해 더하고, 도넛의 비중은 그 결과로 그립니다. |
| "품목별·주차별 재고일수를 히트맵으로 그려 줘." | `pivot`이 긴 표(품목·주차마다 한 행)를 품목 × 주차 격자로 바꿉니다. |
| "평균 국산화율을 게이지로 보여 주고 목표 30%를 표시해 줘." | `summary`가 평균을 내고, `indicator`가 그 값을 게이지로, 목표를 기준선으로, 차이를 %p로 그립니다. |
| "이 노트 차트의 숫자가 CSV와 맞는지 확인해 줘." | `read_charts`의 `compare`가 점마다 CSV 행과 맞춰 보고 다른 값만 알려 줍니다(예: "2026-03: 차트 183.2, 자료 138.2"). |
| "4번 슬라이드의 숫자가 CSV와 맞는지 확인해 줘." | 슬라이드에 적힌 숫자를 적힌 그대로 `check` 한 번에 넣습니다. 답에는 다른 값만 나옵니다(예: "2026-08 · 수출액: 적힌 값 161.0, 자료 160.1"). |
| "CSV에 11월 실적을 넣었어. 이 차트를 다시 그려 줘." | Chart Hands가 만든 차트는 주석에 만든 방법을 남깁니다. `read_charts`가 이것을 `rebuild`로 돌려주고, Verbex가 차트와 사실 줄을 함께 바꿉니다. |
| "이 노트 첫 번째 차트를 보고서용으로 바꾸고 150 목표선을 넣어 줘." | `from_chart`가 기존 차트의 데이터는 그대로 두고 양식과 목표선만 바꿉니다. 손으로 쓴 차트도 됩니다. |
| "이 차트가 안 보여. 고쳐 줘." | `check_chart`가 따옴표 없는 색이나 최상위에 잘못 놓인 `title:`처럼 깨진 줄을 모두 짚어 한 번에 고치게 합니다. |
| "정책 과제를 상태별로 세어 차트로" / "회의를 월별·종류별로 세어 누적 막대로" | Verbex가 노트를 셉니다(`query_notes`, 월 × 종류는 `split_by`). 차트는 그 수를 그대로 씁니다. |
| "노트가 바뀌면 자동으로 갱신되는 차트로 만들어 줘." | Dataview가 켜져 있고 JavaScript 쿼리가 허용돼 있으면 가이드의 본보기로 `dataviewjs` 차트를 씁니다. 둘이 켜져 있는지는 `get_chart_guide`가 알려 줍니다. |

요청은 한국어로도 영어로도 됩니다. `억원`·`명`·`12%`·`$120K`·`3 million` 같은 단위, `2025년 1분기`·`2025 Q1`·`Jan 2025`·`H1 2025` 같은 기간, 도구가 만드는 사실 문장이 두 언어에서 같게 동작합니다. 위 요청은 샘플 볼트에서 소형 모델(gpt-5.4-nano, Gemma 4 31B)로 시험하고 있습니다.

### 받는 결과

마지막 요청을 아래 표(가상 수치)가 든 노트에 보낸 경우입니다.

| 부서 | 연도 | 실적 |
| --- | --- | --- |
| 소재부품과 | 2025 | 120억원 |
| 소재부품과 | 2026 | 96억원 |
| 반도체과 | 2025 | 210억원 |
| 반도체과 | 2026 | 236억원 |
| … | … | … |

`suggest_chart`는 정해진 규칙으로 문장에서 세 가지를 읽습니다.

- 목적: 기간 사이의 증감
- 두 기간: 2025 → 2026
- 강조: 감소가 가장 큰 세 곳(소재부품과, 공급망정책과, 인력양성과)

첫 후보는 부서별 증감을 보여 주는 가로 막대입니다. `build_chart`는 이 후보로 아래 블록을 만들고(여기서는 줄이고 형식을 바꿈), 사실 문장과 출처 줄을 붙입니다. 안의 숫자는 모두 도구가 계산했습니다.

````
```plotly
# chart-hands source: Reports/부서별 사업 실적.md table 1 · rows 6 of 12 · analysis compare 부서 실적 sum 2025→2026 · built 2026-11-24
data:
  - x: [26, 6, -1, -12, -17, -24]
    y: [반도체과, 투자유치과, 클러스터과, 인력양성과, 공급망정책과, 소재부품과]
    type: bar
    orientation: h
    name: 증감
    marker:
      color: ["#CBD5E1", "#CBD5E1", "#CBD5E1", "#C2410C", "#C2410C", "#C2410C"]
    text: [+26억원, +6억원, −1억원, −12억원, −17억원, −24억원]
layout:
  title:
    text: 2026 655억원, 2025 대비 −22억원 (−3.2%) · 양 기간 공통 6곳
  xaxis:
    title:
      text: 증감(억원)
# … 보고서 양식, 값 라벨 설정, 출처 주석은 여기서 생략
```

- 2026 655억원, 2025 대비 −22억원 (−3.2%) · 양 기간 공통 6곳
- 실제 강조 3곳: 인력양성과, 공급망정책과, 소재부품과 · 표시 6곳 중 유효 6곳
- 최댓값: 반도체과 +26억원 · 표시 6곳 중 유효 6곳
- 최솟값: 소재부품과 −24억원 · 표시 6곳 중 유효 6곳

자료: Reports/부서별 사업 실적.md 표 1 · 12행 · 부서별 실적 합계 2025→2026
````

Verbex가 이 조각을 표 아래에 넣고, 에이전트는 그 아래에 해석을 덧붙일 수 있습니다.

### 함께 쓰면 좋은 이유

- **계산을 모델에게 맡기지 않습니다.** 합계, 기간 사이 증감, 순위, 숫자 표기(`−22억원`, `−3.2%`, `$120K`), 사실 문장을 도구가 계산합니다. 모델은 무엇을 요청할지 정하고 결과를 해석합니다. 합계와 반올림은 십진수로 계산해 금액이 끝자리까지 맞습니다. 어떤 모델을 쓰든 같은 자료에서 같은 숫자가 나옵니다.
- **차트마다 숫자의 출처가 남습니다.** 블록 첫 줄에 파일, 표 번호, 행 수, 분석, 만든 날짜가 적히고, 나중에 `read_charts`로 다시 읽을 수 있습니다. 사실 문장에는 표시한 항목 수와 그중 유효한 항목 수도 함께 나옵니다.
- **노트에 들어가기 전에 검사합니다.** `build_chart`는 만든 블록을 Plotly 스키마로 검사하고, 에이전트가 직접 쓰거나 고친 블록은 `check_chart`가 검사합니다. 막대의 값 축이 0에서 시작하지 않는 것 같은 표현상의 문제는 선택 사항인 `advice`로 알려 줍니다.
- **노트에 있는 차트도 맞게 유지됩니다.** `read_charts`로 차트를 원자료와 대조하고, 자료가 바뀌면 다시 만들 인자를 받고, `build_chart`로 숫자는 그대로 둔 채 양식만 바꿀 수 있습니다.
- **허락 없이 바뀌는 것은 없습니다.** Chart Hands 도구는 읽기만 합니다. Verbex는 변경 검토를 거쳐서만 노트에 쓰고, 되돌릴 수 있는 체크포인트를 남깁니다.
- **필요한 요청에만 도구가 나옵니다.** Verbex는 요청이 차트나 자료에 관한 것일 때만 Chart Hands 도구를 모델에게 보입니다. 결과에는 바로 쓸 수 있는 인자(`suggest_chart`의 `build`, `eda_analyze`의 `chartArgs`)가 들어 있고, 오류는 어느 인자가 틀렸는지와 고친 예를 함께 알려 줍니다.
- **문서로도 이어집니다.** HWPX Exporter 0.9.36부터 `plotly`와 `chart-hands-static` 블록을 모두 HWPX 문서 안의 그림으로 넣습니다.

### 쓰는 요령

- Chart Hands를 설치하거나 업데이트한 뒤에는 Verbex **설정 › 도구 관리 › 도구 승인**에서 도구를 승인하십시오. 승인하기 전에는 Verbex가 Chart Hands 도구를 모델에게 보이지 않습니다.
- 모델이 가끔 차트를 답에만 보이고 노트에 넣지 않습니다. 그럴 때 **NEXT**를 누르면 "진행하세요"가 보내지고 모델이 이어서 넣습니다. 답에 이미 "적용됨"이 나왔으면 NEXT를 누르지 마십시오. 같은 차트가 한 번 더 들어갈 수 있습니다.
- 용도("보고서용", "슬라이드용", "흑백 인쇄용")를 함께 말하면 에이전트가 `report`·`slides`·`print` 양식을 고를 수 있습니다.
- 한글(HWPX)로 내보낼 노트라면 그렇게 말하십시오("HWPX 보고서용"). 에이전트가 노트와 문서에서 같은 모양으로 보이는 `staticBlock`을 넣습니다. `plotly` 차트도 문서에 그림으로 들어갑니다. 지도, WebGL 차트, 그림이 든 차트는 들어가지 않습니다.

## `plotly` 블록 쓰는 법

블록 내용은 YAML 또는 JSON(어느 쪽이든 같게 읽습니다)이며, 최상위 키는 다음 네 개만 쓸 수 있습니다.

| 키 | 내용 |
| --- | --- |
| `data` | 트레이스 목록. 트레이스 하나가 계열 하나이며, `type`(`bar`, `scatter`, `pie`, `heatmap` 등)과 값(`x`, `y`, `labels`, `values` 등)을 적습니다. `type`을 생략하면 `scatter`로 그립니다. |
| `layout` | 선택. 제목, 축, 범례, 크기, 여백, 기준선(`shapes`), 주석(`annotations`). |
| `config` | 선택. `displaylogo: false`, `displayModeBar: false`, `scrollZoom: true` 같은 조작 옵션. |
| `fit` | 선택. `off`, `shrink`, `fill` 중 하나. 이 차트에만 **Fit chart width** 설정을 따로 지정합니다. |

이 키들은 Plotly.js의 `Plotly.newPlot(div, data, layout, config)`에 넘기는 객체와 같습니다. 모든 옵션은 [Plotly.js 레퍼런스](https://plotly.com/javascript/reference/)에 있습니다.

문제는 대개 다음 YAML 규칙에서 생깁니다.

- **색은 따옴표로 감쌉니다**: `color: "#2563EB"`. 따옴표가 없으면 `#`부터 YAML 주석이 되어 색이 사라집니다.
- **날짜도 따옴표로 감쌉니다**: `x: ["2026-01-05", "2026-01-12"]`. 그래야 값이 문자열로 남고 Plotly가 날짜로 읽습니다.
- **제목은 객체로 씁니다**: `title: {text: "매출"}`. Plotly.js 4는 문자열로만 쓴 제목을 보여 주지 않습니다.
- **들여쓰기는 공백으로** 하고 탭은 쓰지 않습니다. 트레이스마다 `- `로 시작합니다.
- **JavaScript는 쓸 수 없습니다**: `plotly` 블록에는 값만 적을 수 있어 함수, 변수, `new Date()`는 동작하지 않습니다. 계산한 데이터는 [DataviewJS](#노트-데이터로-그리기-dataviewjs)로 그립니다.

## plotly.com 예제 가져오기

[Plotly.js 예제](https://plotly.com/javascript/)는 JavaScript로 쓰여 있습니다. 값만으로 객체를 만드는 예제라면, 그 객체를 `plotly` 블록에 옮겨 적으면 됩니다. 이 예제는

```js
var trace1 = {x: [1, 2, 3, 4], y: [10, 15, 13, 17], type: 'scatter'};
var trace2 = {x: [1, 2, 3, 4], y: [16, 5, 11, 9], type: 'scatter'};
var layout = {title: {text: 'Two lines'}};
Plotly.newPlot('myDiv', [trace1, trace2], layout);
```

다음과 같이 바뀝니다.

````
```plotly
data:
  - {x: [1, 2, 3, 4], y: [10, 15, 13, 17], type: scatter}
  - {x: [1, 2, 3, 4], y: [16, 5, 11, 9], type: scatter}
layout:
  title: {text: "Two lines"}
```
````

반복문, `Math.random()`, `d3.csv(...)`처럼 값을 계산하는 예제는 DataviewJS 블록에서 실행합니다.

## 노트 데이터로 그리기 (DataviewJS)

노트 내용으로 계산한 차트나 코드를 실행하는 plotly.com 예제는 `dataviewjs` 블록으로 그립니다. [Dataview](https://github.com/blacksmithgu/obsidian-dataview) 플러그인을 설치하고, Dataview 설정에서 **Enable JavaScript Queries**를 켜야 합니다.

명령 팔레트의 **Chart Hands: New Plotly chart (Dataviewjs)**로 시작 블록을 넣을 수 있습니다. plotly.com 예제를 붙여 넣을 때는 `Plotly.newPlot`을 `window.renderPlotly`로 바꾸고 `this.container`에 그립니다.

```js
// plotly.com
Plotly.newPlot('myDiv', data, layout, config);
// 옵시디언의 DataviewJS
window.renderPlotly(this.container, data, layout, config);
```

다음 블록은 달마다 만든 노트 수를 셉니다.

````
```dataviewjs
const counts = {};
for (const page of dv.pages()) {
  const month = page.file.ctime.toFormat('yyyy-MM');
  counts[month] = (counts[month] || 0) + 1;
}
const months = Object.keys(counts).sort();
window.renderPlotly(this.container,
  [{type: 'bar', x: months, y: months.map(m => counts[m]), marker: {color: '#2563EB'}}],
  {title: {text: '월별 새 노트 수'}});
```
````

`window.renderPlotly`는 Plotly를 불러올 때까지 알아서 기다립니다. 다섯째 인자(`'off'`, `'shrink'`, `'fill'`)로 그 차트의 폭 맞춤을 정할 수 있습니다. Plotly.js와 D3가 플러그인에 들어 있으므로, obsidian-plotly와 달리 D3를 볼트에 따로 내려받을 필요가 없습니다. `Plotly`나 `d3`를 직접 쓰는 코드는 먼저 불러와야 합니다.

```js
const { Plotly, d3 } = await window.loadPlotlyLibraries();
```

## 차트가 안 보일 때

| 증상 | 확인할 것 |
| --- | --- |
| 블록이 코드로만 보임 | 플러그인이 켜져 있는지, 코드 블록 언어가 소문자 `plotly`인지 확인합니다. 실시간 미리보기에서는 커서를 블록 밖으로 옮깁니다. |
| `Couldn't render plot:` 뒤에 YAML 오류 | 들여쓰기(탭 대신 공백), 트레이스 앞의 `- `, 닫히지 않은 따옴표나 괄호를 확인합니다. 메시지에 줄 번호가 나옵니다. 값을 한 따옴표로 열고 다른 따옴표로 닫았으면, 오류 아래에 그 줄과 고친 모양이 따로 나옵니다. |
| `The only valid keys are data, layout, config and fit.` | `title`이나 `type` 같은 키가 최상위에 있습니다. `layout` 아래나 트레이스 안으로 옮깁니다. |
| `There should be a valid JSON in this block.` | 블록이 비어 있거나 주석만 있습니다. |
| 차트는 나오는데 색이나 제목이 빠짐 | `#` 색을 따옴표로 감싸고, 제목을 `title: {text: "..."}`로 씁니다. |
| "could not load Plotly" 알림 | 노트를 다시 엽니다. 다음에 차트를 그릴 때 Plotly를 다시 불러옵니다. |
| DataviewJS 블록에 아무것도 안 나옴 | Dataview가 설치되어 있고 JavaScript 쿼리가 켜져 있는지, 코드가 `Plotly.newPlot`이 아니라 `window.renderPlotly(this.container, ...)`를 부르는지 확인합니다. |

## 설정

*설정 → Chart Hands*에서 바꿉니다.

- **Fit chart width**(차트 폭 맞춤): *Shrink only when wider*(기본값)는 노트보다 넓은 차트만 줄입니다. *Always fill the width*는 모든 차트를 노트 폭에 맞춰 늘립니다. *Off*는 원래 크기(`layout.width`, 없으면 Plotly 기본값 700px)를 그대로 둡니다. 한 차트만 바꾸려면 블록에 `fit: off`, `fit: shrink`, `fit: fill`을 적습니다.
- **Keep aspect ratio when shrinking**(줄일 때 가로세로 비율 유지, 기본 켬): 폭과 함께 높이도 줄입니다.
- **Fit the page width when exporting to PDF**(PDF 내보내기 시 페이지 폭에 맞춤, 기본 켬): PDF로 내보내거나 인쇄할 때 페이지보다 넓은 차트를 줄여 잘리지 않게 합니다.

## 예제

아래 블록을 노트에 그대로 붙여 넣으면 차트가 그려집니다. 마지막 예제만 JSON이고 나머지는 YAML입니다. 색은 Chart Hands 팔레트를 썼으니 숫자와 라벨만 내 데이터로 바꿔 쓰면 됩니다.

| 보여 주려는 것 | 예제 |
| --- | --- |
| 시간에 따른 추세 | [목표선이 있는 선 그래프](#목표선이-있는-선-그래프), [범위 슬라이더가 있는 시계열](#범위-슬라이더와-기간-표시가-있는-시계열) |
| 항목 간 비교 | [묶음 막대](#값-라벨이-붙은-묶음-막대), [누적 막대](#누적-막대), [막대와 보조 축의 선](#막대와-보조-축의-선) |
| 전체 중 비중 | [도넛 차트](#도넛-차트), [선버스트](#선버스트) |
| 값의 분포 | [박스 플롯](#박스-플롯) |
| 두 값의 관계 | [버블 차트](#버블-차트) |
| 격자 형태의 값 | [히트맵 습관 기록](#히트맵-습관-기록) |
| 흐름과 누계 | [생키 다이어그램](#생키-다이어그램), [폭포 차트](#폭포-차트) |
| 핵심 지표 | [게이지가 있는 KPI 줄](#게이지가-있는-kpi-줄) |
| 여러 기준의 평가 | [레이더 차트](#레이더-차트) |
| 보기 전환 | [보기를 바꾸는 버튼](#보기를-바꾸는-버튼) |
| JSON 형식 | [JSON과 fit 키](#json과-fit-키) |

### 목표선이 있는 선 그래프

두 계열을 그리고, 작년 계열은 점선으로, 목표값은 `shapes`로 가로선을 긋습니다.

````
```plotly
data:
  - type: scatter
    mode: lines+markers
    name: "2025년"
    x: ["1월", "2월", "3월", "4월", "5월", "6월"]
    y: [32, 35, 31, 40, 43, 47]
    line: {color: "#64748B", dash: dash}
  - type: scatter
    mode: lines+markers
    name: "2026년"
    x: ["1월", "2월", "3월", "4월", "5월", "6월"]
    y: [38, 41, 44, 46, 52, 55]
    line: {color: "#2563EB", width: 3}
layout:
  title: {text: "월간 활성 사용자"}
  hovermode: "x unified"
  yaxis: {title: {text: "사용자 (천 명)"}, rangemode: tozero}
  shapes:
    - {type: line, xref: paper, x0: 0, x1: 1, y0: 50, y1: 50, line: {color: "#C2410C", dash: dot}}
  annotations:
    - {xref: paper, x: 0, y: 50, text: "목표", showarrow: false, xanchor: left, yanchor: bottom}
config:
  responsive: true
  displaylogo: false
```
````

### 값 라벨이 붙은 묶음 막대

````
```plotly
data:
  - {type: bar, name: "계획", x: ["1분기", "2분기", "3분기", "4분기"], y: [120, 140, 160, 180], marker: {color: "#64748B"}}
  - type: bar
    name: "실적"
    x: ["1분기", "2분기", "3분기", "4분기"]
    y: [115, 152, 171, 168]
    marker: {color: "#2563EB"}
    texttemplate: "%{y}"
    textposition: outside
    cliponaxis: false
layout:
  title: {text: "계획 대비 실적"}
  barmode: group
  yaxis: {title: {text: "금액 (백만 원)"}}
```
````

### 누적 막대

`barmode: stack`이면 달마다 항목이 위로 쌓입니다.

````
```plotly
data:
  - {type: bar, name: "주거", x: ["7월", "8월", "9월", "10월"], y: [900, 900, 900, 900], marker: {color: "#2563EB"}}
  - {type: bar, name: "식비", x: ["7월", "8월", "9월", "10월"], y: [420, 465, 390, 440], marker: {color: "#0F766E"}}
  - {type: bar, name: "교통", x: ["7월", "8월", "9월", "10월"], y: [150, 180, 140, 160], marker: {color: "#7C3AED"}}
  - {type: bar, name: "기타", x: ["7월", "8월", "9월", "10월"], y: [230, 310, 205, 260], marker: {color: "#64748B"}}
layout:
  title: {text: "월별 항목별 지출"}
  barmode: stack
  yaxis: {title: {text: "금액 (천 원)"}}
```
````

### 막대와 보조 축의 선

보조 y축은 두 계열의 단위가 다를 때만 씁니다.

````
```plotly
data:
  - {type: bar, name: "주문 수", x: ["1월", "2월", "3월", "4월", "5월", "6월"], y: [320, 340, 390, 410, 460, 480], marker: {color: "#2563EB"}}
  - type: scatter
    mode: lines+markers
    name: "반품률"
    x: ["1월", "2월", "3월", "4월", "5월", "6월"]
    y: [4.2, 3.9, 4.5, 3.6, 3.1, 2.8]
    yaxis: y2
    line: {color: "#C2410C"}
layout:
  title: {text: "주문 수와 반품률"}
  yaxis: {title: {text: "주문 수 (건)"}}
  yaxis2: {title: {text: "반품률 (%)"}, overlaying: "y", side: right, showgrid: false, tickmode: auto, rangemode: tozero}
  legend: {orientation: "h", x: 0, y: -0.15}
```
````

### 도넛 차트

````
```plotly
data:
  - type: pie
    hole: 0.55
    labels: ["집중 작업", "회의", "메일", "행정", "학습"]
    values: [18, 9, 6, 4, 3]
    sort: false
    textinfo: "label+percent"
    marker:
      colors: ["#2563EB", "#C2410C", "#64748B", "#7C3AED", "#0F766E"]
      line: {color: "#FFFFFF", width: 2}
layout:
  title: {text: "이번 주 시간 사용"}
  showlegend: false
  annotations:
    - {text: "40시간", showarrow: false, font: {size: 22}, xref: paper, yref: paper, x: 0.5, y: 0.5}
```
````

### 버블 차트

점 크기로 세 번째 값을 나타내고, `hovertemplate`로 세 값을 함께 보여 줍니다.

````
```plotly
data:
  - type: scatter
    mode: markers+text
    x: [12, 25, 8, 30, 18]
    y: [4.1, 3.6, 4.6, 3.2, 4.3]
    text: ["알파", "베타", "감마", "델타", "엡실론"]
    customdata: [120, 340, 80, 510, 220]
    textposition: "top center"
    marker: {size: [16, 30, 12, 40, 22], color: "#2563EB", opacity: 0.6, line: {color: "#FFFFFF", width: 1}}
    hovertemplate: "%{text}<br>가격 %{x}달러<br>평점 %{y}<br>판매 %{customdata}개<extra></extra>"
layout:
  title: {text: "가격, 평점, 판매량"}
  xaxis: {title: {text: "가격 (달러)"}}
  yaxis: {title: {text: "평점"}}
```
````

### 박스 플롯

분포를 비교합니다. `boxpoints: all`이면 모든 값을 점으로도 보여 줍니다.

````
```plotly
data:
  - {type: box, name: "평일", y: [6.1, 6.5, 6.8, 7.0, 6.2, 5.9, 6.6, 7.1, 6.4, 6.0], boxmean: true, boxpoints: all, jitter: 0.3, marker: {color: "#2563EB"}}
  - {type: box, name: "주말", y: [7.5, 8.2, 7.8, 8.6, 9.0, 7.2], boxmean: true, boxpoints: all, jitter: 0.3, marker: {color: "#0F766E"}}
layout:
  title: {text: "수면 시간"}
  yaxis: {title: {text: "시간"}}
  showlegend: false
```
````

### 히트맵 습관 기록

`z`는 `y` 값마다 한 줄씩인 행 목록입니다. `autorange: reversed`로 첫째 주를 맨 위에 둡니다.

````
```plotly
data:
  - type: heatmap
    x: ["월", "화", "수", "목", "금", "토", "일"]
    y: ["1주", "2주", "3주", "4주"]
    z:
      - [30, 45, 0, 60, 20, 90, 0]
      - [40, 30, 50, 0, 35, 120, 60]
      - [0, 55, 45, 50, 40, 0, 75]
      - [60, 50, 40, 70, 0, 100, 90]
    colorscale: Blues
    texttemplate: "%{z}"
    xgap: 3
    ygap: 3
    colorbar: {title: {text: "분"}}
layout:
  title: {text: "하루 독서 시간"}
  yaxis: {autorange: reversed}
```
````

### 선버스트

`parents`로 각 라벨의 부모를 지정합니다(최상위는 `""`). `branchvalues: total`이면 부모 값은 자식 값의 합이어야 합니다. `type`을 `treemap`이나 `icicle`로 바꾸면 같은 데이터를 다른 모양으로 그립니다.

````
```plotly
data:
  - type: sunburst
    labels: ["프로젝트", "업무", "개인", "보고서", "웹사이트", "텃밭", "외국어"]
    parents: ["", "프로젝트", "프로젝트", "업무", "업무", "개인", "개인"]
    values: [60, 40, 20, 24, 16, 8, 12]
    branchvalues: total
    textinfo: "label+value"
layout:
  title: {text: "이번 달 프로젝트별 시간"}
  margin: {l: 10, r: 10, t: 60, b: 10}
```
````

### 생키 다이어그램

`link.source`와 `link.target`은 `node.label`의 0부터 시작하는 번호입니다.

````
```plotly
data:
  - type: sankey
    node:
      label: ["월급", "부수입", "예산", "주거", "생활비", "저축", "투자"]
      color: ["#2563EB", "#7C3AED", "#64748B", "#C2410C", "#C2410C", "#0F766E", "#0F766E"]
      pad: 18
      thickness: 16
    link:
      source: [0, 1, 2, 2, 2, 2]
      target: [2, 2, 3, 4, 5, 6]
      value: [3000, 500, 1000, 1200, 800, 500]
      color: "rgba(100, 116, 139, 0.25)"
layout:
  title: {text: "돈의 흐름 (천 원)"}
```
````

### 폭포 차트

`measure`로 각 단계를 `absolute`(시작 수준), `relative`(증감), `total`(누계, `y` 값은 무시)로 지정합니다.

````
```plotly
data:
  - type: waterfall
    x: ["월초 잔액", "월급", "월세", "생활비", "저축", "월말 잔액"]
    measure: [absolute, relative, relative, relative, relative, total]
    y: [1200, 3000, -1000, -1200, -800, 0]
    texttemplate: "%{delta:,.0f}"
    textposition: outside
    increasing: {marker: {color: "#0F766E"}}
    decreasing: {marker: {color: "#C2410C"}}
    totals: {marker: {color: "#2563EB"}}
    connector: {line: {color: "#64748B", dash: dot}}
layout:
  title: {text: "이번 달 현금 흐름 (천 원)"}
  showlegend: false
```
````

### 범위 슬라이더와 기간 표시가 있는 시계열

날짜는 따옴표로 감싸 문자열로 둡니다. 회색 띠는 특정 기간을 표시하고, 위쪽 버튼은 최근 1개월·3개월로 확대합니다.

````
```plotly
data:
  - type: scatter
    mode: lines+markers
    name: "거리"
    x: ["2026-01-05", "2026-01-12", "2026-01-19", "2026-01-26", "2026-02-02", "2026-02-09", "2026-02-16", "2026-02-23", "2026-03-02", "2026-03-09", "2026-03-16", "2026-03-23"]
    y: [18, 22, 25, 21, 27, 8, 5, 12, 20, 26, 30, 28]
    line: {color: "#2563EB", width: 2}
layout:
  title: {text: "주간 달리기 거리"}
  xaxis:
    rangeslider: {visible: true}
    rangeselector:
      buttons:
        - {count: 1, label: "1개월", step: month, stepmode: backward}
        - {count: 3, label: "3개월", step: month, stepmode: backward}
        - {step: all, label: "전체"}
  yaxis: {title: {text: "km"}}
  shapes:
    - {type: rect, xref: x, yref: paper, x0: "2026-02-06", x1: "2026-02-20", y0: 0, y1: 1, fillcolor: "rgba(100, 116, 139, 0.15)", line: {width: 0}, layer: below}
  annotations:
    - {xref: x, yref: paper, x: "2026-02-13", y: 1, text: "무릎 부상", showarrow: false, yanchor: bottom}
```
````

### 게이지가 있는 KPI 줄

지표(indicator)는 `grid`와 `domain`으로 배치합니다.

````
```plotly
data:
  - type: indicator
    mode: number+delta
    value: 1284
    title: {text: "방문자"}
    delta: {reference: 1130}
    domain: {row: 0, column: 0}
  - type: indicator
    mode: number+delta
    value: 0.042
    number: {valueformat: ".1%"}
    title: {text: "전환율"}
    delta: {reference: 0.038, valueformat: ".1%"}
    domain: {row: 0, column: 1}
  - type: indicator
    mode: gauge+number
    value: 87
    title: {text: "만족도"}
    gauge:
      axis: {range: [0, 100]}
      bar: {color: "#2563EB"}
      threshold: {value: 90, line: {color: "#C2410C", width: 3}, thickness: 0.8}
    domain: {row: 0, column: 2}
layout:
  grid: {rows: 1, columns: 3, pattern: independent}
  height: 260
  margin: {l: 30, r: 30, t: 50, b: 20}
```
````

### 레이더 차트

윤곽을 닫으려면 첫 점을 끝에 한 번 더 적습니다.

````
```plotly
data:
  - type: scatterpolar
    name: "노트북 A"
    r: [4, 3, 5, 4, 2, 4]
    theta: ["속도", "배터리", "화면", "키보드", "무게", "속도"]
    fill: toself
    line: {color: "#2563EB"}
  - type: scatterpolar
    name: "노트북 B"
    r: [3, 5, 3, 4, 4, 3]
    theta: ["속도", "배터리", "화면", "키보드", "무게", "속도"]
    fill: toself
    line: {color: "#C2410C", dash: dash}
layout:
  title: {text: "노트북 비교 (1~5점)"}
  polar: {radialaxis: {range: [0, 5]}}
```
````

### 보기를 바꾸는 버튼

`updatemenus`로 코드 없이 차트를 바꿉니다. `method: restyle`은 트레이스를 보이거나 숨기고, `method: relayout`은 레이아웃을 바꿉니다.

````
```plotly
data:
  - {type: bar, name: "2025년", x: ["북부", "남부", "동부", "서부"], y: [380, 290, 340, 300], marker: {color: "#64748B"}}
  - {type: bar, name: "2026년", x: ["북부", "남부", "동부", "서부"], y: [420, 310, 380, 290], marker: {color: "#2563EB"}}
layout:
  title: {text: "지역별 매출 (백만 원)", x: 0, xanchor: left}
  margin: {t: 100}
  updatemenus:
    - type: buttons
      direction: right
      x: 0
      y: 1.12
      xanchor: left
      yanchor: bottom
      buttons:
        - {label: "모두", method: restyle, args: [{visible: [true, true]}]}
        - {label: "2025년", method: restyle, args: [{visible: [true, false]}]}
        - {label: "2026년", method: restyle, args: [{visible: [false, true]}]}
    - type: buttons
      direction: right
      x: 1
      y: 1.12
      xanchor: right
      yanchor: bottom
      buttons:
        - {label: "묶음", method: relayout, args: [{barmode: group}]}
        - {label: "누적", method: relayout, args: [{barmode: stack}]}
```
````

### JSON과 `fit` 키

블록은 JSON으로 써도 됩니다. `fit: fill`이면 플러그인 설정과 상관없이 이 차트만 노트 폭에 맞춰 늘립니다.

````
```plotly
{
  "data": [{"type": "bar", "x": ["A", "B", "C"], "y": [3, 5, 2], "marker": {"color": "#2563EB"}}],
  "layout": {"title": {"text": "JSON으로 작성"}},
  "fit": "fill"
}
```
````

## LLM 없이 직접 CSV 탐색하기

CSV 탐색 도구(`eda_profile`, `eda_analyze`, [에이전트용 CSV 탐색](#에이전트용-csv-탐색) 참고)는 일반 함수라서 `dataviewjs` 블록에서 직접 호출하고 결과를 Chart Hands로 그릴 수 있습니다. [노트 데이터로 그리기](#노트-데이터로-그리기-dataviewjs)와 같이 Dataview 플러그인에서 **Enable JavaScript Queries**를 켜야 합니다. 도구는 CSV를 읽기만 하고 바꾸지 않습니다.

`dataviewjs` 블록 맨 위에 아래 도우미를 둡니다. `data/survey.csv`는 볼트 상대 경로이니 본인 파일로 바꾸세요.

````
```dataviewjs
const provider = app.plugins.plugins['chart-hands'][Symbol.for('dev.agentinterop.capability-provider')];
const eda = async (name, args) => (await provider.callTool(name, args)).structuredContent;
const path = 'data/survey.csv';
```
````

아래 예제는 모두 같은 블록에서 이 세 줄 밑에 이어서 씁니다.

### 1. 먼저 데이터 상태 확인 (프로필)

어느 열이 숫자인지, 빈 칸이 얼마나 되는지, 어떤 값이 자주 나오는지 봅니다. `eda_profile`은 한 번에 결과 크기 한도 안에서 열을 최대 40개까지 반환하므로 `nextFrom`으로 끝까지 반복합니다.

```js
const rows = [];
let from = 1;
while (from) {
  const p = await eda('eda_profile', { path, from });
  for (const c of p.columns) {
    rows.push([c.name, c.type, `${(c.missingRate * 100).toFixed(1)}%`, c.distinct,
      c.statistics ? `${c.statistics.min} ~ ${c.statistics.max}` : c.top.map(t => t.value).join(', ')]);
  }
  from = p.nextFrom;
}
dv.table(['열', '자료형', '결측', '고유값', '범위 또는 상위 값'], rows);
```

먼저 볼 것: 숫자여야 하는데 `text`로 나온 열(`N/A`나 `1,200` 같은 값 하나만 있어도 열 전체가 텍스트가 됩니다), 결측 비율이 높은 열, `distinct`가 1인 열(값이 변하지 않음).

### 2. 한 열의 분포 (히스토그램)

```js
const h = await eda('eda_analyze', { path, analysis: { type: 'histogram', columns: ['score'], bins: 10 } });
window.renderPlotly(this.container,
  [{ type: 'bar', x: h.bins.map(b => `${b.lower.toFixed(1)}–${b.upper.toFixed(1)}`), y: h.bins.map(b => b.count), marker: { color: '#2563EB' } }],
  { title: { text: `score (${h.validRows}행, ${h.excludedRows}행 제외)` }, bargap: 0.05 });
```

막대 하나만 유난히 높으면 이상치가 범위를 늘렸을 가능성이 있고, 봉우리가 둘이면 두 집단이 섞여 있을 수 있습니다. `excludedRows`(빈 칸이나 숫자가 아니라서 빠진 행 수)를 꼭 확인하세요.

### 3. 두 열이 함께 움직일까? (상관계수)

```js
const pairs = [['duration', 'score'], ['duration', 'age'], ['score', 'age']];
const out = [];
for (const [a, b] of pairs) {
  const r = await eda('eda_analyze', { path, analysis: { type: 'correlation', columns: [a, b] } });
  out.push([a, b, r.correlation === null ? 'n/a' : r.correlation.toFixed(2), r.validPairs]);
}
dv.table(['A', 'B', 'Pearson r', '사용한 쌍'], out);
```

`r`은 -1~1이며 0에 가까우면 직선 관계가 거의 없다는 뜻입니다. 인과관계를 말해 주지 않고 곡선 관계도 잡지 못하니, 중요한 쌍은 산점도를 그려 본 뒤 판단하세요. `n/a`는 유효 쌍이 두 개 미만이거나 한 열의 값이 변하지 않는다는 뜻입니다.

### 4. 한 열 요약

```js
const s = (await eda('eda_analyze', { path, analysis: { type: 'summary', columns: ['score'] } })).statistics;
dv.paragraph(`n=${s.count}, 평균 ${s.mean?.toFixed(2)}, 중앙값 ${s.median}, 표준편차 ${s.stddevSample?.toFixed(2)}, 범위 ${s.min} ~ ${s.max}`);
```

평균과 중앙값이 많이 다르면 분포가 한쪽으로 치우쳤거나 이상치가 있다는 신호입니다.

### 작업 순서 예

1. 헤더 행(중복 없는 열 이름)이 있는 CSV를 볼트에 저장합니다(예: `data/survey.csv`).
2. 프로필(예제 1)을 실행하고 CSV의 문제를 고칩니다. 빈 칸을 채우거나 지우고, 숫자 열에서 단위와 천 단위 구분 기호를 없앱니다.
3. 관심 있는 열마다 히스토그램(예제 2)을 그립니다.
4. 숫자 열 쌍의 상관계수(예제 3)를 확인합니다.
5. 알게 된 내용을 노트용 차트로 만듭니다. [예제](#예제)의 `plotly` 블록을 쓰거나 같은 숫자를 `window.renderPlotly`에 넘깁니다.

### 한계

- CSV는 헤더가 있어야 하고 최대 100열, 데이터 100,000행, 5 MiB입니다. 구분자는 쉼표만 지원하며, 따옴표로 감싼 필드와 그 안의 줄바꿈은 지원합니다.
- 비어 있지 않은 모든 칸이 단순한 숫자(`12`, `-3.5`, `1e3`)일 때만 숫자 열입니다. `1,200`, `$5`, `50%`, `N/A` 같은 값이 있으면 텍스트 열이 됩니다.
- Pearson 상관계수, 요약, 히스토그램(1~50구간)만 제공합니다. 그 밖의 계산은 프로필 결과를 보고 직접 DataviewJS로 작성하세요.
- 플러그인의 에이전트용 인터페이스를 직접 호출하는 방식이며 명령 팔레트 기능은 아닙니다. `app.plugins.plugins['chart-hands']`는 플러그인 폴더 이름이 `chart-hands`라고 가정합니다.

## 보고서용 차트

보고서·브리핑·결재 문서에 넣을 차트를 볼트 자료에서 만들 때 `build_chart`는 다음 기능을 지원합니다.

- **양식(`style`)**: `report`(정돈된 글꼴, 왼쪽 정렬 제목, 옅은 격자), `print`(흑백 인쇄용 회색 팔레트, 막대 무늬, 흰 배경), `slides`(발표용 큰 글꼴).
- **목표선과 강조**: `target`은 이름표가 붙은 점선 목표선을 그립니다. `highlight`는 지정한 `labels`, 상위·하위(`top`/`bottom`) 항목, 또는 목표 미달·이상(`below_target`/`above_target`) 막대를 강조합니다.
- **단위·설명 줄·자동 값**: `unit`은 값 라벨과 축 제목에 단위를 일관되게 붙이고, `caption`은 차트 아래에 작은 설명 줄을 넣습니다. 볼트 자료(`source`)로 `report`·`print`·`slides` 차트를 만들면 값 축 제목과 출처 줄이 자료에서 자동으로 채워집니다.
- **출처 주석(`# chart-hands source:`)**: 볼트 자료로 만든 블록은 첫 줄에 YAML 주석으로 자료 경로, 표 번호(Markdown 표), 행 수, 조건·정렬·개수 제한·분석 요약, 만든 날짜를 적습니다. Plotly 렌더러는 주석을 무시하고, `read_charts`가 이 줄을 읽어 알려 줍니다.

예시: 분기별 집행률 CSV(수치는 예시입니다)에 `style: "report"`, `target: {value: 90}`, `highlight: {below_target: true}`, `title_from: "facts"`를 주었을 때 `build_chart`가 `reportSnippet`으로 돌려주는 내용 그대로입니다. 분기 라벨에 연도가 없어 시간 순서가 확인되지 않으므로, 제목은 변화가 아니라 목표에 못 미친 분기 수를 말합니다:

````
```plotly
# chart-hands source: data/budget.csv · rows 4 of 4 · built 2026-12-26
# chart-hands build v1: {"type":"bar","source":{"path":"data/budget.csv","labels":"분기"},"series":[{"column":"집행률(%)","name":"집행률"}],"style":"report","target":{"value":90},"highlight":{"below_target":true},"title_from":"facts"}
data:
  - x:
      - Q1
      - Q2
      - Q3
      - Q4
    y:
      - 78
      - 86
      - 92
      - 84
    type: bar
    name: 집행률
    marker:
      color:
        - "#C2410C"
        - "#C2410C"
        - "#CBD5E1"
        - "#C2410C"
    texttemplate: "%{text}"
    textposition: outside
    cliponaxis: false
    text:
      - 78%
      - 86%
      - 92%
      - 84%
layout:
  title:
    text: 목표 90% 미달 3/4항목
    font:
      color: "#0F172A"
      size: 17
    y: 0.965
    yanchor: top
    yref: container
    x: 0
    xanchor: left
    pad:
      l: 8
  xaxis:
    automargin: true
    showgrid: false
    showline: false
    zeroline: false
  yaxis:
    title:
      text: 집행률(%)
      standoff: 10
    automargin: true
    showgrid: true
    gridcolor: "#E2E8F0"
    griddash: dot
    showline: false
    zeroline: false
  margin:
    l: 50
    r: 30
    b: 90
    autoexpand: true
    t: 60
  font:
    color: "#334155"
    family: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif'
    size: 13
  shapes:
    - type: line
      xref: paper
      x0: 0
      x1: 1
      yref: y
      y0: 90
      y1: 90
      line:
        dash: dot
        color: "#C2410C"
  annotations:
    - xref: paper
      x: 0
      xanchor: left
      yref: y
      y: 90
      yanchor: bottom
      showarrow: false
      text: 목표 90%
    - xref: paper
      yref: paper
      x: 0
      y: -0.2
      xanchor: left
      yanchor: top
      showarrow: false
      text: "자료: data/budget.csv · 4행"
      font:
        size: 11
        color: "#6B7280"
config:
  responsive: true
  displaylogo: false
```

- 목표 90% 미달 3/4항목 · 표시 4항목 중 유효 4항목
- 목표 90%보다 낮은 항목: 3개(Q1 78%, Q2 86%, Q4 84%)
- 실제 강조 3항목: Q1, Q2, Q4 · 표시 4항목 중 유효 4항목
- 최댓값: Q3 92% · 표시 4항목 중 유효 4항목
- 최솟값: Q1 78% · 표시 4항목 중 유효 4항목

자료: data/budget.csv · 4행
````

## 노트 속 표를 자료로

소스 모드에서 Markdown 표 안에 커서를 두고 우클릭해 편집기 메뉴를 엽니다. **표 살펴보기**를 누르면 오른쪽 자료 보기에 열 종류, 빈 칸, 합계 행 후보가 나옵니다. **이 표로 차트 만들기**를 누르면 저장하기 전 수정까지 반영해 차트를 추천합니다.

실시간 미리보기에서 그려진 표를 우클릭하면 옵시디언 표 메뉴가 뜹니다. 표 칸을 한 번 클릭한 뒤 명령 팔레트에서 **커서가 있는 표 살펴보기** 또는 **커서가 있는 표로 차트 만들기**를 실행하거나, 노트 파일 메뉴(탭 우클릭 또는 **더 보기**)에서 **노트의 표 살펴보기** 또는 **노트의 표로 차트 만들기**를 고릅니다. 표가 여러 개면 자료 보기의 **표**에서 바꿀 수 있습니다.

목적이나 열을 바꾼 뒤 후보를 미리 보거나, 복사하거나, 표 아래에 넣을 수 있습니다. HWPX나 PPTX로 내보낼 노트에는 그림 차트를 고릅니다. CSV의 파일 메뉴에서는 **표 살펴보기** 또는 **이 표로 차트 만들기**를 고릅니다. 파일 메뉴에 CSV가 보이려면 옵시디언의 **모든 파일 형식 감지**를 켜야 합니다. CSV로 만든 차트는 마지막으로 활성화한 편집 모드 노트에 들어갑니다.

`eda_profile`, `eda_analyze`, `build_chart`, `suggest_chart`는 `.csv`뿐 아니라 Markdown 노트의 파이프 표도 직접 읽을 수 있습니다.

- `path`에 볼트 상대 `.md` 경로를 주고 `table`(1부터 시작, 기본값 `1`; `build_chart`는 `source.table`)로 읽을 표를 고릅니다.
- **지원하지 않는 표**: 인용문(`>`) 안, 목록 안, 4칸 이상 들여쓴 줄, 코드 블록 안의 표는 읽지 않습니다.
- **합계 행 후보**: 첫 비수치 열이 `합계`, `총계`, `소계`, `Total`, `Subtotal`, `Sum` 등인 행은 자동으로 빼지 않고 후보로 알립니다. 다른 행과 함께 더해져 이중 집계되지 않도록 필요할 때 `filter`로 제외할 수 있습니다.

## LLM 에이전트용 도구

옵시디언에서 AI 에이전트를 쓰지 않는다면 이 부분은 건너뛰어도 됩니다.

플러그인 인스턴스에 agentinterop v1 provider가 있어, 호환되는 에이전트 호스트가 도구 정의를 읽고 호출할 수 있습니다(호스트에서 사용자가 승인해야 모델에 보입니다).

- `get_chart_guide`: 작성 안내를 주제별로 돌려줍니다. 필요한 부분만 읽습니다. `basics`는 차트가 답할 질문(추세, 비교, 비중, 분포, 관계, 행렬, 계층, 흐름, 단계, 프로필, KPI)에 맞는 차트 종류를 알려 주고, `report`는 볼트 자료로 보고서용 차트를 만드는 흐름·스타일·목표선·강조·사실 요약을 다룹니다. `statistical`, `hierarchy`, `timeseries`, `scientific`, `maps`, `layout`은 Plotly 고급 차트의 검증된 예제를 담고 있습니다(박스·바이올린, 상관 히트맵, splom, 트리맵·선버스트, 생키, 폭포, 기간 버튼이 있는 캔들스틱, 게이지, 등고선·3D, 극좌표, 삼각 좌표, 평행 좌표, 지도, 서브플롯, 버튼·슬라이더). `style`, `examples`, `dataviewjs`, `errors`는 꾸미기, 기본 예제, DataviewJS, 문제 해결을 다룹니다.
- `suggest_chart`: 볼트 CSV나 Markdown 표를 읽어 열 역할(기간·범주·단위 포함 수치)을 분류하고, 목적이나 사용자 `request`에 맞는 차트 후보 최대 3개를 바로 실행할 수 있는 `build_chart` 인자(`build`), 자료 주의사항, 부족하거나 애매한 항목(`needs`·`confirm`)과 함께 돌려줍니다. 요청 문장에서 차트 형태("누적 막대", "막대로 … 선으로", "도넛", "히트맵"), 이름이 나온 열, 순서 낱말("많은 순", "가장 적은 5개"), 거를 값 하나(예: `2026-W45`)를 읽습니다. 목적을 읽을 수 없으면 자료 모양으로 고른 `overview` 후보를 최대 3개 줍니다.
- `build_chart`: 직접 입력 데이터, 볼트 `source` 행, 또는 `source.analysis`(`eda_analyze`의 `aggregate`·`compare`·`summary`·`pivot` 결과 직접 차트화 — `summary`는 넓은 표의 열마다 한 값이나 비중, `pivot`은 긴 표를 격자나 범주별 계열로)로 `plotly` 블록을 만들고 검사합니다. 보고서 스타일·목표선·강조·`title_from: "facts"`를 지원하며, 결정적으로 계산한 `facts`·`titleDraft`·`factLines`·`reportSnippet`을 함께 돌려줍니다. 종류: 선, 영역, 막대, 가로 막대, 콤보(막대+선, 보조 축 선택), 산점도, 버블, 파이, 도넛, 트리맵, 선버스트, 폭포, 깔때기, 히스토그램, 박스, 바이올린, 히트맵, 레이더, 지표(indicator). 선·영역·막대·산점도 계열에는 범위 슬라이더를 붙일 수 있습니다. 지표는 `gauge`와 `target`으로 게이지가 되고, 종류 이름으로 `gauge`를 주어도 됩니다. 산점도·버블 점에는 `source.labels`나 `labels`로 이름이 붙고, 이름은 30개까지 표시됩니다. 행이 하나뿐인 표는 열이 막대가 됩니다. 첫 값이 `total`인 폭포 차트는 그 값에서 시작합니다. 기간 열로 정렬하면 시간순이고, 순위 가로 막대는 첫 항목이 맨 위에 옵니다. `from_chart: {path, chart}`를 주면 노트의 기존 차트를 데이터는 그대로 두고 양식·목표선·제목·캡션만 바꾼 블록과 바꿀 줄 범위를 돌려줍니다.

  호환되는 짧은 데이터에는 HWPX 내보내기용 `staticBlock`도 반환합니다. `chart-hands-static` 블록은 Chart Hands에서 미리 볼 수 있고 지원하는 HWPX Exporter가 데이터로부터 PNG를 생성합니다. 입력에는 JSON 데이터만 허용합니다. `<`, `>`, `&`, `$`는 원문 문자로 표시하며 HTML이나 수식으로 해석하지 않습니다. 제어 문자와 외부 소스는 지원하지 않습니다. 블록이 없으면 이 경로를 사용할 수 없습니다. 실제 저장은 내보내기 도구의 승인 절차를 따릅니다.
- `check_chart`: `plotly` 블록 내용을 검사합니다(YAML/JSON, 최상위 키, `fit` 값, 따옴표 없는 `#` 색상·날짜·문자열 제목·JavaScript 값·배열 길이 불일치 같은 흔한 실수, 고급 트레이스의 데이터 형태(트리맵 parents, 생키 링크, 캔들스틱 가격, 폭포 measure, 격자 `z`, 없어진 mapbox 종류), Plotly 속성 검사). 차트를 무효로 만들지 않는 선택적 표현 참고(`advice`)도 함께 알립니다. YAML을 읽지 못할 때도 따옴표 없는 색, 최상위에 잘못 놓인 키, 탭, 다른 따옴표로 닫은 값처럼 짐작되는 원인을 줄마다 짚어 줍니다. 빈 `fit: {}`는 `fit`이 없는 것으로 봅니다.
- `read_charts`: 노트의 `plotly` 블록 위치·트레이스·제목·출처 주석·문제·advice 수를 20개씩 알려 줍니다. `build_chart`로 만든 차트에는 지금 자료로 다시 만들 인자(`rebuild`)와 사실 줄까지 포함한 줄 범위(`snippet`)를 줍니다. `chart`와 `compare: {path, labels, columns}`를 주면 차트 하나를 원자료와 대조해 다른 값과 한쪽에만 있는 라벨을 알려 줍니다.

데이터 도구(`eda_profile`, `eda_analyze`, `build_chart`, `suggest_chart`)의 결과 한도는 16,000자(`maxResultChars`)입니다. 어떤 도구도 노트를 바꾸거나 차트를 그리지 않습니다. 에이전트는 돌려받은 블록을 호스트의 노트 편집 도구로 삽입합니다. 안내 문구는 영어입니다.

### 에이전트용 CSV 탐색

호환 에이전트 호스트에서 `eda_profile`에 볼트 상대 CSV `path`를 전달하면 열별 추정 자료형, 결측 건수와 비율, 고유값 수, 빈도가 높은 텍스트 값, 숫자의 사분위수·평균·표본 표준편차를 조회합니다. 한 번에 결과 크기 한도 안에서 열을 최대 40개까지 반환하며 `nextFrom`으로 이어서 읽습니다. CSV는 고유하고 비어 있지 않은 열 이름을 포함해야 하며 최대 100열, 데이터 100,000행, 5 MiB입니다. 따옴표로 감싼 필드와 줄바꿈을 지원합니다. 빈 값과 공백만 있는 값은 결측입니다. 단일 단위의 숫자 표기(`12%`, `3억원`, `1.2K`, `3 million`, `USD 1,200`, `12 pp`, `△5`, `(1,234)`)는 숫자로 인식하고 기간 열은 영어 월 이름(`Jan 2025`, `January 2025`, `Jan-2025`)과 반기(`H1`, `H2`)도 인식하며, 단위가 섞인 열은 계산을 거절합니다.

`eda_analyze`에 `path`와 분석 명세를 전달합니다. 예: `{"type":"correlation","columns":["duration","score"],"method":"pearson"}` 또는 `{"type":"summary","columns":["score"]}`. `compare`는 두 기간 비교(`period: {column, base, target}`) 또는 계획·기준 열 대비 비교를 수행해 그룹별 증감·증감률(또는 달성 비율)·한쪽 기간에만 있는 그룹·공통 그룹 합계를 돌려줍니다. 빈 값이나 숫자가 아닌 값으로 제외된 행 수를 반환합니다. 상관계수는 두 열이 모두 숫자인 행으로 계산하며 유효 쌍이 두 개 미만이거나 어느 한 열의 분산이 0이면 `null`입니다. 사분위수는 선형 보간하며 표준편차는 표본 기준입니다. 도구는 볼트를 읽기만 하고 파일의 코드나 SQL을 실행하지 않으며 Plotly와 D3를 로드하지 않습니다. 분석 결과는 차트 정의와 분리되어 있어 에이전트가 결과를 바탕으로 `build_chart` 또는 Plotly 블록을 사용할 수 있습니다. `build_chart`는 자신이 만든 블록을 Plotly 스키마로 검사하며, 직접 쓰거나 고친 블록은 `check_chart`로 검사합니다.

`filter`에는 조건을 8개까지 넣으며, 모두 맞는 행을 고릅니다. 한 열에 `eq`를 여러 개 넣거나 `contains`에 `A|B`를 넣으면 그 값 가운데 하나인 행을 고릅니다. `summary`에서 열 이름을 `*`로 주면 `columns`의 열마다 따로 견주어 조건에 맞지 않는 셀만 뺍니다. 설문의 문항마다 들어 있는 무응답 코드를 뺄 때 쓰며, 뺀 셀 수는 `leftOutCells`에 나옵니다. 조건이 그런 코드를 한 열에서만 뺐으면 결과가 그 값이 남아 있는 열을 알려 줍니다. `build_chart`는 그런 코드가 들어간 듯한 평균을 바로 그리지 않고 쓸 조건을 한 번 알려 주며, 같은 호출을 다시 보내면 그립니다. 기간 열의 조건은 표기가 달라도(`2026-09`, `2026.9`, `2026년 9월`) 기간의 앞뒤 순서를 따릅니다. 남는 행이 없으면 그 열에 있는 값을 알려 줍니다.

`rows`는 고른 행의 값을 행 번호와 함께 돌려줍니다. `check`는 노트, 문서, 슬라이드, 웹 페이지에 적힌 값을 자료와 대조합니다. `written`에 행마다 배열 하나씩 `columns` 순서로 넣고, 맨 앞에는 키(기간이나 항목)를 둡니다. 답에는 다른 값과 한쪽에만 있는 키만 나오며, 반올림하면 같은 값은 같은 것으로 봅니다.

다른 분석: `summary`에 `by`(범주 열)를 주면 나열한 열마다 집단별 함수 값을 집단 안과 전체에서 순위와 함께 돌려줍니다(최대 20열). `pivot`에 `function: "count"`와 열 `[응답, 집단]`을 주면 집단별 응답 수·비중·순위·순위 줄을 셉니다. `states`에 열 `[집단, 기간, 상태]`를 주면 집단마다 같은 상태가 이어진 구간, 바뀐 시점, 빠진 기간, 상태가 엇갈린 기간, 마지막 상태를 보여 줍니다. `analysis.type`을 생략했을 때 주어진 키와 열을 받는 형식이 하나뿐이면 그 형식으로 읽고 결과에 그렇게 적습니다. 아니면 오류가 가능한 형식을 보여 줍니다.

`aggregate`의 `analysis.limit` 기본값은 60이고 허용 범위는 1–100입니다. 결과에는 `groupCount`, `truncated`, `groups`, 차트 레이블과 값이 포함됩니다. 잘린 경우 반환된 묶음 수 `returnedGroups`, 적용된 `limit`, `maxLimit`, 나머지를 얻는 방법을 설명하는 `note`도 포함됩니다. 묶음이 100개를 넘으면 `filter`로 행을 좁히세요. `aggregate`에는 페이지 매개변수가 없습니다.

분포 집계는 `{"type":"histogram","columns":["score"],"bins":10}`으로 요청합니다. 구간은 왼쪽 끝을 포함하고 오른쪽 끝을 제외하되 마지막 구간은 최댓값도 포함합니다. 모든 값이 같으면 구간 하나를 반환합니다.

### agentinterop v1 provider란

agentinterop v1 provider는 AI 에이전트 기능을 수행하는 다른 옵시디언 플러그인에서 MCP-like API를 제공하는 개발자 자체 규약으로, 공인된 표준은 아닙니다. 특정 에이전트 호스트를 몰라도, 에이전트를 실행하는 플러그인이 다른 플러그인의 도구를 찾아 쓸 수 있게 하려는 것입니다.

이 규약의 장점:

- **플러그인끼리 묶이지 않습니다.** provider는 플러그인 인스턴스에 놓인 평범한 객체입니다. 이 플러그인은 어떤 에이전트 플러그인도 가져다 쓰거나 의존하지 않으며, 에이전트 플러그인이 없어도 똑같이 동작합니다.
- **모든 처리가 내 컴퓨터 안에서 끝납니다.** 도구 호출은 Obsidian 안의 함수 호출입니다. 따로 띄울 서버도, 열어 둘 포트도, 네트워크 요청도 없습니다.
- **사용자가 결정합니다.** 호스트는 사용자가 승인한 플러그인의 도구만 모델에게 보여 줍니다. 도구마다 효과(이 플러그인은 `pure`·`read`)를 밝히므로, 호스트는 이 플러그인의 어떤 도구도 파일을 바꾸지 않는다는 것을 압니다.
- **모델이 보는 도구 목록이 짧습니다.** 키워드와 그룹 덕분에 호스트가 요청과 관련 있는 도구만 내놓을 수 있습니다.

현재 agentinterop v1을 구현한 에이전트 호스트는 **Verbex**뿐입니다: [EverydayMind/obsidian-verbex](https://github.com/EverydayMind/obsidian-verbex).

Chart Hands의 구현 방식:

- 플러그인 인스턴스의 `Symbol.for('dev.agentinterop.capability-provider')` 키에 provider를 둡니다. provider는 `protocol: 'agentinterop'`, `protocolVersion: 1`, `describe()`(provider 정보·지침·JSON Schema 입력을 가진 도구 정의 반환), `callTool(name, args)`(`content`와 `structuredContent` 또는 코드가 있는 오류 반환)를 가집니다.
- 도구 정의의 `_meta`에 `dev.agentinterop/` 접두사로 `effect`(`pure`/`read`), `group`, `keywords`, `resourceTypes`, `maxResultChars` 힌트를 둡니다. 호스트는 요청에 "plotly", "차트", "그래프" 같은 키워드가 있을 때만 모델에게 이 도구를 보여 줍니다.
- 로드·언로드 때 워크스페이스 이벤트 `agentinterop:providers-changed`를 발생시켜 호스트가 도구 목록을 갱신하게 합니다.
- 모든 도구는 읽기 전용이며 노트를 바꾸거나 차트를 그리지 않습니다.

## 설치

**커뮤니티 플러그인 목록에서**(Chart Hands가 등록된 뒤): *설정 → 커뮤니티 플러그인*에서 제한 모드가 켜져 있으면 끄고, **탐색**에서 **Chart Hands**를 찾아 **설치**한 뒤 **활성화**합니다.

**직접 설치**:

1. [최신 릴리스](https://github.com/EverydayMind/obsidian-chart-hands/releases/latest)에서 `main.js`, `manifest.json`, `styles.css`를 내려받습니다.
2. `<볼트>/.obsidian/plugins/chart-hands/` 폴더를 만들고 세 파일을 넣습니다. `.obsidian` 폴더는 운영체제에 따라 숨김 폴더로 보이지 않을 수 있습니다.
3. 옵시디언을 다시 시작하거나 커뮤니티 플러그인 목록을 새로 고친 뒤, *설정 → 커뮤니티 플러그인*에서 **Chart Hands**를 켭니다.

## 라이선스

MIT. Copyright (c) 2021 Dmitriy Shulha, (c) 2026 everydaymind. Plotly.js(MIT), D3(ISC), decimal.js(MIT, (c) 2025 Michael Mclaughlin)는 각각의 라이선스로 포함되어 있습니다.
