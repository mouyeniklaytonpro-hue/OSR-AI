/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

for (const extension of [".ts", ".tsx"]) {
  Module._extensions[extension] = (module, filename) => {
    const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    module._compile(output.outputText, filename);
  };
}
Module._extensions[".css"] = () => {};
let state = [];
let index = 0;
let detailState = [];
let detailIndex = 0;
let testDetailHooks = false;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "react" && parent?.filename.endsWith("/app/Departments.tsx")) return {
    ...React,
    useState(initial) {
      const current = index++;
      if (!(current in state)) state[current] = typeof initial === "function" ? initial() : initial;
      return [state[current], (value) => { state[current] = value; }];
    },
  };
  if (request === "react" && parent?.filename.endsWith("/app/DepartmentDetail.tsx")) return {
    ...React,
    useState(initial) {
      if (!testDetailHooks) return React.useState(initial);
      const current = detailIndex++;
      if (!(current in detailState)) detailState[current] = typeof initial === "function" ? initial() : initial;
      return [detailState[current], (value) => { detailState[current] = typeof value === "function" ? value(detailState[current]) : value; }];
    },
  };
  if (request === "next/image") return { __esModule: true, default: ({ src, alt }) => React.createElement("img", { src, alt }) };
  return originalLoad.call(this, request, parent, isMain);
};
const Departments = require("./app/Departments.tsx").default;
const DepartmentDetail = require("./app/DepartmentDetail.tsx").default;
const { previewAgents, previewDepartments, previewDepartmentMissions, previewDepartmentBaseline } = require("./mock-data.ts");
Module._load = originalLoad;

function render() { index = 0; return Departments(); }
function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}
function html() { return renderToStaticMarkup(render()); }
function table() { return html().match(/<tbody>[\s\S]*?<\/tbody>/)[0]; }
function click(label) {
  const button = elements(render(), (node) => node.type === "button" && (node.props["aria-label"] === label || node.props.children === label))[0];
  assert.ok(button, label);
  button.props.onClick();
}

test("registre complet, missions cohérentes et statuts honnêtes", () => {
  state = [];
  assert.equal(previewDepartments.length, 9);
  assert.equal(previewDepartments.filter((item) => item.division === "WORK SUPPORT").length, 5);
  assert.equal(previewDepartments.filter((item) => item.division === "LIFE SUPPORT").length, 4);
  assert.equal(previewDepartmentMissions.filter((item) => item.departmentId === null).length, 2);
  for (const department of previewDepartments) {
    const agent = previewAgents.agents.find((item) => item.id === department.agentId);
    assert.ok(agent);
    assert.equal(department.tint, agent.tint);
    assert.equal(department.name, agent.role);
  }
  const output = html();
  for (const agent of previewAgents.agents) assert.ok(output.includes(agent.photo), agent.name);
  for (const text of ["Non connectée en aperçu", "9 · prototype visuel", "Transversale · Jarvis", "Priorités &amp; alertes", "Timeline fictive"]) assert.ok(output.includes(text), text);
  assert.doesNotMatch(output, /SAFTI|Le Ryad|Uber Eats|Opérationnel|Connectées/);
});

test("sélection, filtres et période utilisent les données fictives", () => {
  state = [];
  let tree = render();
  const select = elements(tree, (node) => node.type === "select")[0];
  select.props.onChange({ target: { value: "month" } });
  tree = render();
  const taskTotal = previewDepartmentMissions.reduce((sum, item) => sum + item.tasks.month, 0);
  assert.ok(renderToStaticMarkup(tree).includes(`${taskTotal}</strong>`));
  click("Filtrer les missions : Loisirs, Voyages & Expériences, Naomi");
  let output = table();
  assert.ok(output.includes("Préparer une sortie"));
  assert.ok(output.includes("Organisation d’un week-end"));
  assert.ok(!output.includes("Audit SEO du site vitrine"));
  click("Life");
  output = table();
  assert.ok(output.includes("Organisation d’un week-end"));
  click("Effacer la sélection");
  output = table();
  assert.ok(output.includes("Objectif d’épargne"));
  assert.ok(!output.includes("Audit SEO du site vitrine"));
  click("Work");
  output = table();
  assert.ok(output.includes("Audit SEO du site vitrine"));
  assert.ok(!output.includes("Objectif d’épargne"));
  tree = render();
  const status = elements(tree, (node) => node.type === "button" && Array.isArray(node.props.children) && node.props.children[0] === "À valider")[0];
  status.props.onClick();
  output = table();
  assert.ok(output.includes("Plan commercial"));
  assert.ok(!output.includes("Audit SEO du site vitrine"));
});

test("cartes compactes et bande équipe utilisent les neuf agents sans portraits dans les cartes", () => {
  state = [];
  const tree = render();
  const cards = elements(tree, (node) => node.type === "article" && node.props.className?.startsWith("dept-card"));
  const team = elements(tree, (node) => node.type === "section" && node.props.className === "glass dept-team")[0];
  assert.equal(cards.length, 9);
  assert.equal(elements(cards, (node) => node.type === "button" && node.props.className === "dept-card-select").length, 9);
  assert.equal(elements(cards, (node) => node.props.src).length, 0);
  const members = elements(team, (node) => node.type === "div" && node.props.className?.startsWith("dept-team-agent"));
  assert.equal(members.length, 9);
  assert.equal(members[5].props.className, "dept-team-agent dept-team-agent--life");
  assert.deepEqual(members.map((member) => elements(member, (node) => node.props.src)[0].props.src), previewAgents.agents.map((agent) => agent.photo));
  assert.match(renderToStaticMarkup(team), /9\/9 en ligne \(fictif\)/);
});

test("recliquer sur une carte désélectionne le département et rétablit les missions", () => {
  state = [];
  const label = "Filtrer les missions : Marketing & SEO, Alex";
  click(label);
  assert.doesNotMatch(table(), /Objectif d’épargne/);
  click(label);
  assert.match(table(), /Objectif d’épargne/);
});

test("variations des KPI calculées à partir des périodes fictives", () => {
  state = [];
  for (const period of ["week", "month"]) {
    if (period === "month") elements(render(), (node) => node.type === "select")[0].props.onChange({ target: { value: period } });
    const tasks = previewDepartmentMissions.reduce((sum, item) => sum + item.tasks[period], 0);
    const completed = previewDepartmentMissions.reduce((sum, item) => sum + item.tasks[period === "week" ? "completedWeek" : "completedMonth"], 0);
    const expected = [
      previewDepartmentMissions.filter((item) => item.status === "En cours").length - previewDepartmentBaseline[period].missions,
      previewDepartmentMissions.filter((item) => item.project && item.status !== "Terminées").length - previewDepartmentBaseline[period].projects,
      tasks - previewDepartmentBaseline[period].tasks,
      Math.round(completed / tasks * 100) - previewDepartmentBaseline[period].execution,
    ];
    const trends = elements(render(), (node) => node.type === "article" && node.props.className === "glass dept-metric")
      .map((metric) => elements(metric, (node) => typeof node.type === "function" && node.type.name === "Trend")[0].props.difference);
    assert.deepEqual(trends, expected);
  }
});

test("taux d'exécution fictif entre 88 et 94 % et pastilles de département courtes avec titre complet", () => {
  state = [];
  for (const period of ["week", "month"]) {
    if (period === "month") elements(render(), (node) => node.type === "select")[0].props.onChange({ target: { value: period } });
    const tasks = previewDepartmentMissions.reduce((sum, item) => sum + item.tasks[period], 0);
    const completed = previewDepartmentMissions.reduce((sum, item) => sum + item.tasks[period === "week" ? "completedWeek" : "completedMonth"], 0);
    const rate = Math.round(completed / tasks * 100);
    assert.ok(rate >= 88 && rate <= 94, `${period} ${rate}`);
    assert.ok(renderToStaticMarkup(render()).includes(`${rate} %</strong>`));
  }
  const tags = elements(render(), (node) => node.type === "span" && node.props.className === "dept-tag dept-tag--department");
  assert.ok(tags.length >= 9);
  for (const tag of tags) assert.ok(previewDepartments.some((item) => item.name === tag.props.title && !tag.props.children.includes(" ")), tag.props.title);
  const labels = tags.map((tag) => tag.props.children);
  for (const label of ["Loisirs", "Conciergerie", "Finance", "Santé"]) assert.ok(labels.includes(label), label);
});

const everyDepartment = () => previewDepartments.map((department) => ({ department, agent: previewAgents.agents.find((item) => item.id === department.agentId) }));

test("ouverture et retour conservent la sélection et les filtres pour les neuf départements", () => {
  for (const { department, agent } of everyDepartment()) {
    state = [];
    click(department.division === "WORK SUPPORT" ? "Work" : "Life");
    click(`Filtrer les missions : ${department.name}, ${agent.name}`);
    const select = elements(render(), (node) => node.type === "select")[0];
    select.props.onChange({ target: { value: "month" } });
    const status = elements(render(), (node) => node.type === "button" && Array.isArray(node.props.children) && node.props.children[0] === "En cours")[0];
    status.props.onClick();
    const before = html();
    click("Ouvrir la page du département");
    const detail = render();
    assert.equal(detail.props.id, agent.id);
    detail.props.onBack();
    assert.equal(html(), before, department.name);
  }
});

test("les neuf pages détaillées contiennent les douze blocs et les mentions prévues", () => {
  for (const { department, agent } of everyDepartment()) {
    state = [];
    click(`Filtrer les missions : ${department.name}, ${agent.name}`);
    click("Ouvrir la page du département");
    const output = html();
    for (const label of ["Mission du département", "Indicateurs de performance", "Missions en cours", "Projets actifs", "Liste des tâches", "Compétences et capacités", "Outils et intégrations", "Historique d’activité", "Alertes et validations", `Conversation avec ${agent.name}`, "Missions transversales via Jarvis"]) assert.ok(output.includes(label), `${agent.name} ${label}`);
    assert.match(output, /Directeur :/);
    assert.doesNotMatch(output, /Voir tous les modules/);
    assert.equal((output.match(/<li><span aria-hidden="true">✦<\/span><b>/g) ?? []).length, agent.id === "darius" ? 7 : 8, agent.name);
    assert.ok(output.indexOf("Missions transversales via Jarvis") > output.indexOf("Conversation avec"));
    assert.match(output, /dept-detail-cross/);
    assert.match(output, /disabled="" placeholder="Écrire un message/);
    assert.doesNotMatch(output, /Connectée|Opérationnel/);
    assert.equal(output.includes("Autonomie graduée"), agent.id === "kaito", agent.name);
    assert.equal(output.includes("Assistant de bien-être et de prévention, ne remplace pas un professionnel de santé"), agent.id === "darius");
    assert.equal(output.includes("Information, éducation et simulation ; pas de conseil réglementé."), agent.id === "nisha");
  }
});

test("plus aucun bouton de page détaillée désactivé", () => {
  for (const { department, agent } of everyDepartment()) {
    state = [];
    click(`Filtrer les missions : ${department.name}, ${agent.name}`);
    const tree = render();
    assert.equal(elements(tree, (node) => node.type === "button" && node.props.children === "Page détaillée : à venir").length, 0, department.name);
    assert.ok(elements(tree, (node) => node.type === "button" && node.props.children === "Ouvrir la page du département" && !node.props.disabled).length === 1, department.name);
  }
});

test("filtres, modules et tâches du détail répondent localement", () => {
  for (const id of previewDepartments.map((item) => item.id)) {
    detailState = [];
    testDetailHooks = true;
    const renderDetail = () => { detailIndex = 0; return DepartmentDetail({ id, onBack() {}, icon: null, start: new Date(2026, 11, 1) }); };
    try {
      let tree = renderDetail();
      const checkbox = elements(tree, (node) => node.type === "input" && node.props.type === "checkbox")[0];
      checkbox.props.onChange({ target: { checked: true } });
      tree = renderDetail();
      assert.equal(elements(tree, (node) => node.type === "input" && node.props.type === "checkbox")[0].props.checked, true);
      elements(tree, (node) => node.type === "button" && Array.isArray(node.props.children) && node.props.children[0] === "À valider")[0].props.onClick();
      tree = renderDetail();
      assert.equal(elements(tree, (node) => node.type === "tbody")[0].props.children.length, 1);
    } finally {
      testDetailHooks = false;
    }
  }
});
