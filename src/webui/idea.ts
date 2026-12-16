import type { CompassContext } from './context.ts';
import { qqPurposeGroups } from '../compass/evidence.ts';
import { checkIdea } from '../compass/search.ts';
import type { Catalog, Platform } from '../compass/types.ts';
import type { PanelStrings } from './i18n.ts';

type IdeaCandidate = ReturnType<typeof checkIdea>['candidates'][number];

export function renderIdeaResults(ctx: CompassContext, s: PanelStrings, root: HTMLElement, catalog: Catalog,
  query: string, platform: Platform, actions: {
    renderCard(candidate: IdeaCandidate): HTMLElement;
    cardClass: string;
    editedRequirements?: readonly string[];
    onEditRequirements(requirements: string[] | undefined): void;
  }): void {
  const zh = s.lang === 'zh' || s.lang === 'zh-Hant';
  const label = (cn: string, en: string) => zh ? cn : en;
  const result = checkIdea(catalog, query, platform, Infinity, actions.editedRequirements);
  const { ui } = ctx;
  const verdict = ui.h('div', 'un-cmp-verdict');
  const stamp = new Date(result.asOf).toLocaleString(s.locale);
  verdict.append(ui.h('strong', null, s.ideaScannedMeta(result.scanned, result.matched)));
  if (result.requirements.length) {
    const supported = result.candidates.filter(candidate => candidate.covered.length > 0).length;
    verdict.append(ui.h('p', 'un-cmp-muted', label(
      `${supported} 项有能力依据 · ${result.matched - supported} 项仅文字相关`,
      `${supported} with capability evidence · ${result.matched - supported} text-only matches`,
    )));
  }
  if (result.requirements.length) verdict.append(ui.h('p', null,
    label('本次已核对的能力：', 'Capabilities checked in this scan: ') + result.requirements.join(' · ')));
  if (result.uncovered.length) verdict.append(ui.h('p', null,
    label('当前资料未找到声明：', 'No declarations found for: ') + result.uncovered.join(' · ')));
  if (!result.overview) {
    verdict.append(ui.h('p', 'un-cmp-muted', label(
      '输入中的其他要求可手动补到核对项里。',
      'Add any other requirements to the checklist.',
    )));
    const edit = ui.h('details', 'un-cmp-fold un-cmp-idea-edit');
    edit.append(ui.h('summary', null, label('修改要核对的能力', 'Edit capabilities to check')));
    const input = ui.h('textarea');
    input.rows = 3;
    input.maxLength = 500;
    input.setAttribute('aria-label', label('每行一项能力', 'One capability per line'));
    input.placeholder = label('每行一项能力，例如「导出到飞书」', 'One capability per line, e.g. Export to Lark');
    input.value = result.requirements.join('\n');
    const save = ui.button(label('按这些能力重查', 'Check these capabilities'), {
      size: 'sm', variant: 'primary', onClick: () => actions.onEditRequirements([...new Set(input.value.split(/\n|[；;]/)
        .map(line => line.trim()).filter(Boolean))].slice(0, 12)),
    });
    const restore = ui.button(label('恢复自动识别', 'Restore automatic detection'), {
      size: 'sm', onClick: () => actions.onEditRequirements(undefined),
    });
    const controls = ui.h('div', 'un-cmp-idea-edit-actions');
    controls.append(save, restore);
    const editor = ui.h('div', 'un-cmp-idea-edit-body');
    editor.append(input, controls);
    edit.append(editor);
    verdict.append(edit);
  }
  verdict.append(ui.h('p', 'un-cmp-muted un-cmp-idea-source', label(
    `目录时间 ${stamp} · ${result.coverage.details} 项具备可查工具声明 · 候选标注所选系统`,
    `Catalog fetched ${stamp} · ${result.coverage.details} packages with published tools · platform support shown`,
  )));
  root.append(verdict);

  type Candidate = IdeaCandidate;
  const appendPage = (parent: HTMLElement, candidates: readonly Candidate[]) => {
    const list = ui.h('div', actions.cardClass);
    let shown = 0;
    const status = ui.h('span', 'un-cmp-muted');
    status.setAttribute('role', 'status');
    const more = ui.button(label('查看更多', 'Show more'), { size: 'sm', onClick: () => next() });
    function next() {
      const batch = candidates.slice(shown, shown + 6);
      list.append(...batch.map(actions.renderCard));
      shown += batch.length;
      status.textContent = label(`已展示 ${shown} / ${candidates.length}`, `Showing ${shown} / ${candidates.length}`);
      more.hidden = shown >= candidates.length;
    }
    parent.append(list, status, more);
    next();
  };

  const branch = (parent: HTMLElement, title: string, candidates: Candidate[], open = false) => {
    if (!candidates.length) return;
    const details = ui.h('details', 'un-cmp-idea-branch');
    details.append(ui.h('summary', null, `${title} · ${candidates.length}`));
    const populate = () => {
      if (details.open && details.childElementCount === 1) appendPage(details, candidates);
    };
    details.addEventListener('toggle', populate, { signal: ctx.signal });
    details.open = open;
    parent.append(details);
    populate();
  };

  if (!result.candidates.length) {
    root.append(ui.placeholder(label('当前市场资料未找到相关候选。', 'No related packages found in the available market data.')));
    return;
  }
  if (result.overview) {
    const tree = ui.h('section', 'un-cmp-idea-tree');
    tree.append(ui.h('h3', null, 'QQ'));
    const byId = new Map(result.candidates.map(candidate => [candidate.id, candidate]));
    const assigned = new Set<string>();
    for (const group of qqPurposeGroups(catalog.packages.filter(pkg => byId.has(pkg.id)))) {
      const candidates = group.packages.map(pkg => byId.get(pkg.id)!);
      for (const candidate of candidates) assigned.add(candidate.id);
      branch(tree, zh ? group.title : group.titleEn, candidates);
    }
    branch(tree, label('其他文字匹配', 'Other text matches'), result.candidates.filter(candidate => !assigned.has(candidate.id)));
    root.append(tree);
  } else if (result.requirements.length) {
    branch(root, label('已识别能力均有声明', 'All recognized capabilities declared'), result.candidates.filter(x => !x.missing.length), true);
    branch(root, label('部分能力有声明', 'Some recognized capabilities declared'), result.candidates.filter(x => x.missing.length && x.covered.length), true);
    branch(root, label('文字相关，能力待核实', 'Related text, capabilities unverified'), result.candidates.filter(x => !x.covered.length));
  } else {
    appendPage(root, result.candidates);
  }
}
