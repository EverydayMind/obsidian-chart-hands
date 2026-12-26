import { Component, getIcon, ItemView, MarkdownRenderer, MarkdownView, Notice, requireApiVersion, TFile } from 'obsidian';
import { inspectColumns } from './column-roles.js';
import { getLocale } from './locale.js';
import { findTables, tableDataset } from './markdown-table.js';
import { SUGGEST_GOALS } from './suggest.js';
import {
    aggregateNames, candidateModel, captureTable, chartMarkdown, columnSummary, DATA_TEXT_LIMIT, goalNames,
    localizedName, locateTable, needsModel, noteInsertion, profileMarkdown, readCsv
} from './data-panel-model.js';

export const DATA_VIEW_TYPE = 'chart-hands-data-view';
const t = (ko, en) => getLocale() === 'ko' ? ko : en;

export function entryLabels() {
    return {
        profile: t('표 살펴보기', 'Profile table'),
        chart: t('이 표로 차트 만들기', 'Chart this table'),
        profileNote: t('노트의 표 살펴보기', 'Profile a table in this note'),
        chartNote: t('노트의 표로 차트 만들기', 'Chart a table in this note'),
        profileCommand: t('커서가 있는 표 살펴보기', 'Profile table at cursor'),
        chartCommand: t('커서가 있는 표로 차트 만들기', 'Chart table at cursor')
    };
}

export function chartPanelIcon() {
    return typeof getIcon === 'function' && !getIcon('bar-chart-3') ? 'bar-chart' : 'bar-chart-3';
}
export function notifyDataViewUnavailable() {
    new Notice(t('자료 보기를 열지 못했습니다.', 'The data view could not be opened.'));
}

export function markdownLeaf(leaf, file, source = false) {
    const view = leaf?.view;
    return view instanceof MarkdownView && view.file instanceof TFile && (!file || view.file === file)
        && view.editor && (!source || view.getMode() === 'source') ? view : undefined;
}

function liveNote(workspace, leaf, file, source) {
    if (!leaf) return;
    let result;
    workspace.iterateAllLeaves(item => {
        if (item === leaf) result = markdownLeaf(item, file, source);
    });
    return result;
}

function findNote(workspace, file, preferredLeaf) {
    const preferred = liveNote(workspace, preferredLeaf, file);
    if (preferred?.getMode() === 'source') return preferred;
    let editing, open = preferred;
    workspace.iterateAllLeaves(leaf => {
        const view = markdownLeaf(leaf, file);
        if (!view) return;
        open ??= view;
        if (view.getMode() === 'source') editing ??= view;
    });
    return editing ?? open;
}

export async function openDataView(workspace, section, target, current) {
    const leaf = workspace.getLeavesOfType(DATA_VIEW_TYPE)[0] ?? workspace.getRightLeaf(false);
    if (!leaf) return;
    if (leaf.getViewState().type !== DATA_VIEW_TYPE) await leaf.setViewState({ type: DATA_VIEW_TYPE, active: false });
    if (!current()) return;
    if (requireApiVersion('1.7.2')) {
        // A panel restored behind another tab stays deferred; load it first so its saved state cannot replace this request.
        await leaf.loadIfDeferred();
        if (!current()) return;
        await workspace.revealLeaf(leaf);
    }
    else {
        workspace.setActiveLeaf(leaf, { focus: true });
        if (workspace.rightSplit?.collapsed) workspace.rightSplit.expand();
    }
    if (current() && leaf.view instanceof ItemView && leaf.view.getViewType() === DATA_VIEW_TYPE) {
        await leaf.view.show(section, target);
    }
}

const paragraph = (el, text) => el.createEl('p', { text });
function button(parent, text, action) {
    const el = parent.createEl('button', { text, attr: { type: 'button' } });
    el.onclick = action;
    return el;
}
function details(parent, label) {
    const el = parent.createEl('details');
    el.createEl('summary', { text: label });
    return el;
}
function select(parent, label, entries, value, change) {
    const field = parent.createEl('label', { cls: 'chart-hands-data-field' });
    field.createSpan({ text: label });
    const input = field.createEl('select');
    for (const [key, name] of entries) input.createEl('option', { text: name, attr: { value: key } });
    input.value = value ?? '';
    input.onchange = () => change(input.value);
    return input;
}
const option = value => [value, value];
const automatic = () => ['', t('자동', 'Automatic')];
const choose = () => ['', t('고르세요', 'Choose…')];
const missingTable = () => t('커서 자리에 표가 없습니다.', 'There is no table at the cursor.');
const changedTable = () => t('차트를 만든 뒤 표가 바뀌었거나 같은 표가 여럿입니다. 다시 실행하세요.', 'The table changed or there are multiple identical tables. Run again.');
const editNote = () => t('넣을 노트를 편집 모드로 여세요.', 'Open a note in editing mode to insert the chart.');
const insertLabel = () => t('노트에 넣기', 'Insert in note');

export function createDataView(leaf, host) {
    class DataView extends ItemView {
        generation = 0;
        section = 'profile';
        choices = {};
        insertButtons = [];

        getViewType() { return DATA_VIEW_TYPE; }
        getDisplayText() { return t('자료 보기', 'Data view'); }
        getIcon() { return chartPanelIcon(); }
        getState() {
            if (!this.target) return {};
            const { file, path, table } = this.target;
            return { section: this.section, path: file?.path ?? path, ...(table ? { table } : {}) };
        }
        async setState(state, result) {
            this.reset();
            this.section = state?.section === 'chart' ? 'chart' : 'profile';
            this.target = typeof state?.path === 'string' && state.path
                ? { path: state.path, table: Number.isInteger(state.table) && state.table > 0 ? state.table : undefined }
                : undefined;
            this.restored = Boolean(this.target);
            this.draw();
            await super.setState(state, result);
        }
        async onOpen() {
            for (const event of ['layout-change', 'active-leaf-change', 'file-open']) {
                this.registerEvent(this.app.workspace.on(event, () => this.refreshInsertButtons()));
            }
            this.draw();
        }
        async onClose() { this.dispose(); }
        onunload() { this.dispose(); }
        dispose() {
            this.reset();
            this.target = undefined;
            this.insertButtons = [];
            this.contentEl.empty();
        }
        clearPreview() {
            const preview = this.preview;
            this.preview = undefined;
            if (preview) {
                preview.owner?.unload();
                preview.parent.empty();
            }
        }
        reset() {
            this.generation++;
            this.clearPreview();
            this.origin = undefined;
            this.tableChoices = undefined;
            this.snapshot = undefined;
            this.result = undefined;
            this.roles = undefined;
            this.choices = {};
            this.columnsOpen = false;
            this.status = '';
        }
        async show(section, target) {
            this.reset();
            this.section = section;
            this.target = target;
            this.app.workspace.requestSaveLayout();
            await this.run(target.captured);
        }
        async readOrigin(captured, generation) {
            const { workspace } = this.app;
            const { target } = this;
            const path = target.file?.path ?? target.path;
            const file = this.app.vault.getAbstractFileByPath(path);
            if (!(file instanceof TFile) || (target.file && target.file !== file)) {
                throw new Error(t('자료 파일을 찾을 수 없습니다.', 'The data file could not be found.'));
            }
            const ext = file.extension.toLowerCase();
            if (ext !== 'csv' && ext !== 'md') throw new Error(t('CSV나 표가 있는 노트를 여세요.', 'Open a CSV or a note containing a table.'));
            const view = ext === 'md' ? findNote(workspace, file, target.leaf) : undefined;
            let text = captured?.text ?? view?.editor.getValue();
            if (text === undefined) {
                try { text = await this.app.vault.cachedRead(file); }
                catch { throw new Error(t('자료 파일을 읽을 수 없습니다.', 'The data file could not be read.')); }
            }
            if (generation !== this.generation) return;
            if (text.length > DATA_TEXT_LIMIT) throw new Error(t('자료는 글 길이 5 MiB까지 읽을 수 있습니다.', 'Data can be read up to a text length of 5 MiB.'));
            if (ext === 'csv') return { file, text, dataset: readCsv(text, getLocale()) };
            const locale = getLocale();
            const tables = captured?.tables ?? findTables(text, locale);
            if (tables.length > 1) {
                this.tableChoices = { file, tables: tables.map(({ index, startLine, headers }) => ({ index, startLine, headers })) };
            }
            let table = captured?.table;
            if (!table) {
                let selected = tables[(target.table ?? 1) - 1];
                if (target.original) {
                    const located = locateTable(text, target.original, locale);
                    const cursor = view?.editor.getCursor().line;
                    selected = located.table ? tables[located.table.index - 1] : tables.find(item =>
                        item.startLine <= cursor + 1 && cursor + 1 <= (item.rows.at(-1)?.line ?? item.startLine + 1));
                }
                if (!selected) throw new Error(missingTable());
                table = captureTable(text, selected);
            }
            const { headers } = table;
            if (headers.some(name => !name) || new Set(headers).size !== headers.length) {
                throw new Error(t(`머리글이 비었거나 겹칩니다 (${headers.join(', ')}).`, `Some headers are empty or duplicated (${headers.join(', ')}).`));
            }
            return {
                file, text, table, dataset: tableDataset(text, table.index, locale),
                leaf: captured ? target.leaf : view?.leaf, editor: captured ? captured.editor : view?.editor
            };
        }
        async run(captured) {
            if (!this.target) return;
            this.restored = false;
            this.snapshot = undefined;
            this.origin = undefined;
            this.tableChoices = undefined;
            this.roles = undefined;
            this.choices = {};
            this.columnsOpen = false;
            await this.calculate(async generation => {
                const origin = await this.readOrigin(captured, generation);
                if (generation !== this.generation) return;
                this.origin = origin;
                this.snapshot = { path: origin.file.path, dataset: origin.dataset };
                const { file, table, leaf } = origin;
                this.target = { file, ...(table ? { table: table.index, original: table, leaf } : {}) };
                this.app.workspace.requestSaveLayout();
                return this.compute(generation);
            });
        }
        async calculate(compute) {
            const generation = ++this.generation;
            this.result = undefined;
            this.status = t('자료를 살펴보는 중…', 'Reading data…');
            this.draw();
            try {
                const result = await compute(generation);
                if (generation !== this.generation) return;
                this.result = result;
                this.status = this.section === 'chart' && this.snapshot.dataset.overflow ? this.overflowMessage() : '';
            } catch (error) {
                if (generation !== this.generation) return;
                this.status = error.message;
            }
            this.draw();
        }
        compute(generation) {
            if (this.section === 'profile') return host.provider.profileForPerson(this.snapshot);
            const { dataset } = this.snapshot;
            if (dataset.overflow) return;
            this.roles ??= inspectColumns(dataset).map(({ name, role, distinctValues, twoReadings }) => {
                const open = Boolean(twoReadings);
                return { name, role, open, amounts: role === 'numeric' || open, ...(role === 'period' || open ? { distinctValues } : {}) };
            });
            const { goal, label, values, fn, periodColumn, base, target, targetValue } = this.choices;
            return host.provider.suggestForPerson(this.snapshot, {
                ...(goal ? { goal } : {}), ...(label ? { label } : {}), ...(values?.length ? { values } : {}),
                ...(fn ? { function: fn } : {}),
                ...(base && target ? { period: { column: periodColumn, base, target } } : {}),
                ...(targetValue !== undefined ? { target_value: targetValue } : {})
            }, () => generation === this.generation);
        }
        recalculate() { return this.calculate(generation => this.compute(generation)); }
        switchSection(section) {
            if (this.section === section) return;
            this.section = section;
            this.app.workspace.requestSaveLayout();
            return this.snapshot ? this.recalculate() : this.run(this.target?.captured);
        }
        overflowMessage() {
            return t('넘친 칸의 값은 살펴보기에 들어가지 않았습니다. 이 표로 차트를 만들려면 칸을 맞추세요.',
                'Extra cells were left out of the profile. Match the number of cells to the header to chart this table.');
        }
        targetLabel() {
            const { file, path, table } = this.target;
            const name = file?.name ?? path.split('/').at(-1);
            if (!table) return name;
            const prefix = t(`${name} · 표 ${table}`, `${name} · Table ${table}`);
            return this.tableLabel(prefix, this.origin?.table);
        }
        tableLabel(prefix, table) {
            if (!table) return prefix;
            const headers = table.headers.slice(0, 3).join(', ') + (table.headers.length > 3 ? '…' : '');
            return t(`${prefix} · ${table.startLine}줄 · 머리글 ${headers}`, `${prefix} · Line ${table.startLine} · Headers ${headers}`);
        }
        draw() {
            this.clearPreview();
            this.insertButtons = [];
            const root = this.contentEl;
            root.empty();
            root.addClass('chart-hands-data-view');
            if (!this.target) return;
            root.createEl('h4', { text: this.targetLabel() });
            if (!this.restored && this.tableChoices) {
                const { file, tables } = this.tableChoices;
                const entries = tables.map(table => [String(table.index), this.tableLabel(t(`표 ${table.index}`, `Table ${table.index}`), table)]);
                select(root, t('표', 'Table'), entries, String(this.target.table ?? 1), value => {
                    this.target = { file, table: Number(value) };
                    return this.run();
                });
            }
            const sections = root.createDiv({ cls: 'chart-hands-data-actions' });
            const labels = entryLabels();
            if (!this.restored) {
                for (const [section, label] of [['profile', labels.profile], ['chart', t('차트 만들기', 'Make chart')]]) {
                    const tab = button(sections, label, () => void this.switchSection(section));
                    tab.setAttribute('aria-pressed', String(section === this.section));
                }
            }
            button(sections, t('다시 실행', 'Run again'), () => void this.run());
            if (this.status) root.createEl('p', { text: this.status, attr: { role: 'status' } });
            if (!this.result) return;
            if (this.section === 'profile') this.drawProfile(root);
            else this.drawChart(root);
        }
        drawProfile(root) {
            const result = this.result;
            paragraph(root, t(`${result.rowCount}행 · ${result.columnCount}열`, `${result.rowCount} rows · ${result.columnCount} columns`));
            const disclosure = (count, rows, heading, description) => {
                if (!count) return;
                const group = details(root, heading);
                for (const row of rows) {
                    const text = description(row);
                    if (row.line && this.origin.editor) button(group, text, () => this.jump(row.line));
                    else paragraph(group, text);
                }
            };
            disclosure(result.rowIssueCount, result.rowIssues,
                t(`칸 수가 머리글과 다른 행 ${result.rowIssueCount}개 (처음 10개까지)`, `${result.rowIssueCount} rows with a different cell count (up to 10 shown)`),
                ({ line, actual, expected }) => t(`${line}줄 · ${actual}칸 / 머리글 ${expected}칸`, `Line ${line} · ${actual} cells / ${expected} headers`));
            if (result.overflow) paragraph(root, this.overflowMessage());
            disclosure(result.summaryRowCount, result.summaryRowCandidates,
                t(`합계 행으로 보이는 행 ${result.summaryRowCount}개 (처음 10개까지)`, `${result.summaryRowCount} possible total rows (up to 10 shown)`),
                ({ line, rowNumber, label, column }) => {
                    const position = line ? t(`${line}줄`, `Line ${line}`) : t(`${rowNumber}행`, `Row ${rowNumber}`);
                    return `${position} · ${column} · ${label}`;
                });
            for (const column of result.columns) {
                const model = columnSummary(column, getLocale());
                const group = details(root, model.text);
                for (const detail of model.details) paragraph(group, detail);
            }
            const actions = root.createDiv({ cls: 'chart-hands-data-actions' });
            button(actions, t('복사', 'Copy'), () => void this.copy(profileMarkdown(result.columns, getLocale())));
            button(actions, entryLabels().chart, () => void this.switchSection('chart'));
        }
        jump(line) {
            const { leaf, file, editor, text } = this.origin;
            const workspace = this.app.workspace;
            const view = liveNote(workspace, leaf, file, true);
            if (view?.editor !== editor || editor.getValue() !== text) {
                new Notice(t('살펴본 뒤 노트가 바뀌었습니다. 다시 실행하세요.', 'The note changed after profiling. Run again.'));
                return;
            }
            workspace.setActiveLeaf(leaf, { focus: true });
            moveToLine(editor, line - 1);
        }
        drawChart(root) {
            const locale = getLocale();
            const result = this.result;
            const choices = this.choices;
            const needs = needsModel(result, this.snapshot.dataset.rows.length, locale);
            const change = (key, value) => {
                choices[key] = value || undefined;
                void this.recalculate();
            };
            const goals = [['', localizedName(goalNames, 'auto', locale)], ...SUGGEST_GOALS.map(goal => [goal, localizedName(goalNames, goal, locale)])];
            select(root, t('목적', 'Purpose'), goals, choices.goal, goal => {
                if (goal === 'distribution' || goal === 'relationship') delete choices.label;
                if (goal !== 'compare' && goal !== 'change') {
                    delete choices.periodColumn;
                    delete choices.base;
                    delete choices.target;
                }
                if (goal !== 'target') delete choices.targetValue;
                delete choices.fn;
                change('goal', goal);
            });
            this.drawColumnChoices(root, needs, change);
            if (needs.aggregate || choices.fn) {
                select(root, t('집계', 'Aggregation'), [choose(), ...['sum', 'mean'].map(fn => [fn, localizedName(aggregateNames, fn, locale)])], choices.fn, fn => change('fn', fn));
            }
            if (needs.periods || choices.periodColumn || choices.base) this.drawPeriods(root, needs);
            if (needs.target || choices.targetValue !== undefined) {
                const field = root.createEl('label', { cls: 'chart-hands-data-field' });
                field.createSpan({ text: t('목표값', 'Target value') });
                const input = field.createEl('input', { type: 'number', attr: { step: 'any' } });
                input.value = choices.targetValue ?? '';
                input.onchange = () => {
                    choices.targetValue = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : undefined;
                    void this.recalculate();
                };
            }
            for (const message of [...needs.messages, ...(result.cautions ?? []), ...(result.notes ?? []), ...(result.readings ?? [])]) paragraph(root, message);
            select(root, t('넣을 꼴', 'Chart format'), [
                ['interactive', t('대화형 차트', 'Interactive chart')],
                ['static', t('그림 차트(HWPX·PPTX로 내보낼 노트)', 'Image chart (for HWPX or PPTX export)')]
            ], host.format, format => {
                this.generation++;
                host.format = format;
                this.draw();
            });
            if (!result.candidates.length && !needs.messages.length) paragraph(root, t('표시할 후보가 없습니다.', 'There are no candidates to show.'));
            for (const candidate of result.candidates) this.drawCandidate(root, candidate);
            this.refreshInsertButtons();
        }
        drawColumnChoices(root, needs, change) {
            const { choices } = this;
            const group = details(root, t('열 바꾸기', 'Change columns'));
            group.open = this.columnsOpen || needs.openColumns;
            group.ontoggle = () => { this.columnsOpen = group.open; };
            if (!['distribution', 'relationship'].includes(choices.goal)) {
                const labels = this.roles.filter(column => !choices.values?.includes(column.name)).map(column => option(column.name));
                select(group, t('항목 열', 'Label column'), [automatic(), ...labels], choices.label, name => change('label', name));
            }
            const field = group.createEl('fieldset', { cls: 'chart-hands-data-values' });
            field.createEl('legend', { text: t('값 열', 'Value columns') });
            const values = choices.values ?? [];
            for (const { name, amounts } of this.roles) {
                if (!amounts || name === choices.label) continue;
                const label = field.createEl('label');
                const check = label.createEl('input', { type: 'checkbox' });
                label.createSpan({ text: name });
                check.checked = values.includes(name);
                check.disabled = !check.checked && values.length >= 12;
                check.onchange = () => change('values', check.checked ? [...values, name] : values.filter(value => value !== name));
            }
        }
        drawPeriods(root, needs) {
            const columns = this.roles.filter(({ role, open }) => role === 'period' || open && needs.periodColumn);
            const { choices } = this;
            const column = columns.find(item => item.name === choices.periodColumn) ?? (columns.length === 1 ? columns[0] : undefined);
            if (needs.periodColumn || columns.length > 1) {
                select(root, t('기간 열', 'Period column'), [choose(), ...columns.map(item => option(item.name))], column?.name, name => {
                    const hadPair = choices.base && choices.target;
                    choices.periodColumn = name || undefined;
                    delete choices.base;
                    delete choices.target;
                    if (hadPair) void this.recalculate();
                    else this.draw();
                });
            }
            if (!column) return;
            const periodOptions = [choose(), ...column.distinctValues.map(option)];
            for (const [key, label] of [['base', t('기준 기간', 'Base period')], ['target', t('비교 기간', 'Comparison period')]]) {
                select(root, label, periodOptions, choices[key], value => {
                    const hadPair = choices.base && choices.target;
                    choices[key] = value || undefined;
                    const other = key === 'base' ? 'target' : 'base';
                    if (value && value === choices[other]) delete choices[other];
                    choices.periodColumn = column.name;
                    if (hadPair || (choices.base && choices.target)) void this.recalculate();
                    else this.draw();
                });
            }
        }
        drawCandidate(root, candidate) {
            const card = root.createEl('article', { cls: 'chart-hands-data-candidate' });
            const model = candidateModel(candidate, getLocale());
            card.createEl('h5', { text: model.name });
            if (model.details.length) paragraph(card, model.details.join(' · '));
            paragraph(card, candidate.why);
            for (const caution of candidate.cautions ?? []) paragraph(card, caution);
            if (model.reason) paragraph(card, t(`이 후보는 만들 수 없습니다. ${model.reason}`, `This candidate could not be built. ${model.reason}`));
            const { text, reason } = chartMarkdown(candidate.built, host.format, getLocale());
            if (reason) paragraph(card, reason);
            const actions = card.createDiv({ cls: 'chart-hands-data-actions' });
            const preview = card.createDiv({ cls: 'chart-hands-data-preview' });
            button(actions, t('미리보기', 'Preview'), () => void this.showPreview(preview, text)).disabled = !text;
            const action = { available: Boolean(text) };
            action.insert = button(actions, insertLabel(), () => void this.insert(text, action.file));
            this.insertButtons.push(action);
            button(actions, t('복사', 'Copy'), () => void this.copy(text)).disabled = !text;
        }
        async showPreview(parent, text) {
            this.clearPreview();
            const generation = this.generation;
            const owner = new Component();
            const el = parent.createDiv();
            const preview = { owner, parent };
            this.preview = preview;
            owner.load();
            try {
                await MarkdownRenderer.render(this.app, text, el, this.origin.file.path, owner);
            } catch {
                if (this.preview === preview && generation === this.generation) {
                    owner.unload();
                    preview.owner = undefined;
                    el.empty();
                    paragraph(el, t('미리보기를 그리지 못했습니다.', 'The preview could not be rendered.'));
                }
            } finally {
                if (this.preview !== preview || generation !== this.generation) el.remove();
            }
        }
        async copy(text) {
            try {
                await navigator.clipboard.writeText(text);
                new Notice(t('복사했습니다.', 'Copied.'));
            } catch { new Notice(t('클립보드에 복사하지 못했습니다.', 'Could not copy to the clipboard.')); }
        }
        csvDestination() {
            const leaf = host.lastNote();
            const view = liveNote(this.app.workspace, leaf, undefined, true);
            return view && this.app.vault.getAbstractFileByPath(view.file.path) === view.file ? view : undefined;
        }
        refreshInsertButtons() {
            if (!this.insertButtons.length) return;
            const table = this.origin?.table;
            const file = table ? this.origin.file : this.csvDestination()?.file;
            const destination = file?.name;
            for (const action of this.insertButtons) {
                action.file = file;
                const { insert, available } = action;
                insert.disabled = !available || !destination || Boolean(this.inserting);
                insert.setText(destination ? `${insertLabel()}: ${destination}` : insertLabel());
                insert.title = destination ? '' : editNote();
            }
        }
        async insert(text, expectedFile) {
            if (this.inserting || !text) return;
            this.inserting = true;
            this.refreshInsertButtons();
            const generation = this.generation;
            const { workspace } = this.app;
            const { origin } = this;
            try {
                let view;
                if (origin.table) {
                    if (this.app.vault.getAbstractFileByPath(origin.file.path) !== origin.file) {
                        new Notice(changedTable());
                        return;
                    }
                    view = liveNote(workspace, origin.leaf, origin.file, true);
                    if (!view || view.editor !== origin.editor) view = findNote(workspace, origin.file);
                    if (view?.getMode() !== 'source') {
                        const recent = workspace.getMostRecentLeaf(workspace.rootSplit);
                        const target = recent && !recent.getViewState().pinned ? recent : workspace.getLeaf('tab');
                        await target.openFile(origin.file, { state: { mode: 'source' } });
                        if (generation !== this.generation) return;
                        view = liveNote(workspace, target, origin.file, true);
                    }
                } else {
                    const destination = this.csvDestination();
                    if (destination?.file === expectedFile) view = destination;
                }
                if (!view) { new Notice(editNote()); return; }
                const { editor } = view;
                const currentText = editor.getValue();
                const table = origin.table && (currentText === origin.text ? origin.table : locateTable(currentText, origin.table, getLocale()).table);
                if (origin.table && !table) { new Notice(changedTable()); return; }
                const insertion = noteInsertion(currentText, editor.getCursor(), text, getLocale(), table);
                if (!insertion) {
                    new Notice(t('넣을 자리 앞의 코드 블록이나 속성 영역을 닫으세요.', 'Close the code block or properties section before inserting here.'));
                    return;
                }
                editor.replaceRange(insertion.text, insertion.position);
                workspace.setActiveLeaf(view.leaf, { focus: true });
                moveToLine(editor, insertion.firstLine);
            } catch {
                if (generation === this.generation) new Notice(t('노트에 넣을 자리를 확인하지 못했습니다.', 'Could not find a place to insert in the note.'));
            } finally {
                this.inserting = false;
                this.refreshInsertButtons();
            }
        }
    }
    return new DataView(leaf);
}

function moveToLine(editor, line) {
    const pos = { line, ch: 0 };
    editor.setCursor(pos);
    editor.scrollIntoView({ from: pos, to: pos }, true);
    editor.focus();
}
