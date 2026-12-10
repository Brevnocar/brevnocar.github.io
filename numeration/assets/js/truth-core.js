/*
 * truth-core.js — разбор и вычисление логических выражений,
 * построение таблиц истинности. Работает в браузере (window.TruthCore)
 * и в Node.js (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TruthCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PREC = { '¬': 6, '∧': 5, '⊕': 4, '∨': 3, '→': 2, '↔': 1 };
  const ASSOC = { '∧': true, '∨': true, '⊕': true, '→': false, '↔': false };
  const NAMES = {
    '¬': 'НЕ (отрицание)',
    '∧': 'И (конъюнкция)',
    '⊕': 'XOR (исключающее ИЛИ)',
    '∨': 'ИЛИ (дизъюнкция)',
    '→': 'импликация',
    '↔': 'эквивалентность'
  };
  const MAX_VARS = 8;

  function tokenize(input) {
    const tokens = [];
    const s = String(input == null ? '' : input);
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }

      let op = null;
      if (ch === '¬' || ch === '~' || ch === '!') op = '¬';
      else if (ch === '∧' || ch === '&' || ch === '·' || ch === '*') op = '∧';
      else if (ch === '∨' || ch === '|' || ch === '+') op = '∨';
      else if (ch === '⊕' || ch === '^') op = '⊕';
      else if (ch === '→' || ch === '≡') op = ch === '≡' ? '↔' : '→';
      else if (ch === '↔') op = '↔';

      if (op) {
        tokens.push({ type: 'OP', value: op, pos: i });
        i++;
        continue;
      }
      if (ch === '-' && s[i + 1] === '>') {
        tokens.push({ type: 'OP', value: '→', pos: i }); i += 2; continue;
      }
      if (ch === '=' && s[i + 1] === '>') {
        tokens.push({ type: 'OP', value: '→', pos: i }); i += 2; continue;
      }
      if (ch === '<' && s.slice(i, i + 3) === '<->') {
        tokens.push({ type: 'OP', value: '↔', pos: i }); i += 3; continue;
      }
      if (ch === '<' && s.slice(i, i + 3) === '<=>') {
        tokens.push({ type: 'OP', value: '↔', pos: i }); i += 3; continue;
      }
      if (ch === '(') { tokens.push({ type: 'LP', value: '(', pos: i }); i++; continue; }
      if (ch === ')') { tokens.push({ type: 'RP', value: ')', pos: i }); i++; continue; }
      if (/[A-Za-z]/.test(ch)) {
        tokens.push({ type: 'VAR', value: ch.toUpperCase(), pos: i });
        i++;
        continue;
      }
      if (/[0-9]/.test(ch)) {
        throw {
          message: 'Цифра «' + ch + '» недопустима. В выражении используются только переменные A, B, C… и логические операции.',
          pos: i
        };
      }
      throw {
        message: 'Непонятный символ «' + ch + '». Используйте ¬, ∧, ∨, ⊕, →, ↔ и скобки.',
        pos: i
      };
    }
    tokens.push({ type: 'END', value: '', pos: s.length });
    return tokens;
  }

  function parse(input) {
    let tokens;
    try {
      tokens = tokenize(input);
    } catch (err) {
      return { ok: false, error: err.message || 'Ошибка в записи выражения.', pos: err.pos };
    }
    if (tokens.length === 1) {
      return { ok: false, error: 'Введите логическое выражение, например A ∨ B ∧ ¬C.', pos: 0 };
    }

    let index = 0;
    let prev = null;

    function peek() { return tokens[index]; }
    function next() { prev = tokens[index]; return tokens[index++]; }
    function isOp(op) { return peek().type === 'OP' && peek().value === op; }
    function expect(type, message) {
      const t = peek();
      if (t.type !== type) {
        throw { message: message, pos: t.pos };
      }
      return next();
    }
    function describe(t) {
      if (t.type === 'END') return 'конец выражения';
      if (t.type === 'LP') return '(';
      if (t.type === 'RP') return ')';
      return '«' + t.value + '»';
    }
    function emptyOperandError() {
      const t = peek();
      if (t.type === 'END') {
        if (prev && prev.type === 'OP') {
          return { message: 'После знака «' + prev.value + '» ожидалось выражение (переменная или скобка).', pos: t.pos };
        }
        if (prev && prev.type === 'LP') {
          return { message: 'После «(» ожидалось выражение.', pos: t.pos };
        }
        return { message: 'Выражение закончилось неожиданно: не хватает операнда.', pos: t.pos };
      }
      if (t.type === 'RP') {
        return { message: 'Перед «)» ожидалось выражение.', pos: t.pos };
      }
      return { message: 'Здесь ожидалась переменная или «(», а встретилось ' + describe(t) + '.', pos: t.pos };
    }

    function parseEquiv() {
      let left = parseImpl();
      while (isOp('↔')) {
        const op = next().value;
        const right = parseImpl();
        left = { type: 'bin', op: op, left: left, right: right, start: left.start, end: right.end };
      }
      return left;
    }
    function parseImpl() {
      const left = parseOr();
      if (isOp('→')) {
        const op = next().value;
        const right = parseImpl();
        return { type: 'bin', op: op, left: left, right: right, start: left.start, end: right.end };
      }
      return left;
    }
    function parseOr() {
      let left = parseXor();
      while (isOp('∨')) {
        const op = next().value;
        const right = parseXor();
        left = { type: 'bin', op: op, left: left, right: right, start: left.start, end: right.end };
      }
      return left;
    }
    function parseXor() {
      let left = parseAnd();
      while (isOp('⊕')) {
        const op = next().value;
        const right = parseAnd();
        left = { type: 'bin', op: op, left: left, right: right, start: left.start, end: right.end };
      }
      return left;
    }
    function parseAnd() {
      let left = parseUnary();
      while (isOp('∧')) {
        const op = next().value;
        const right = parseUnary();
        left = { type: 'bin', op: op, left: left, right: right, start: left.start, end: right.end };
      }
      return left;
    }
    function parseUnary() {
      if (isOp('¬')) {
        const opToken = next();
        const child = parseUnary();
        return { type: 'not', child: child, start: opToken.pos, end: child.end };
      }
      return parsePrimary();
    }
    function parsePrimary() {
      const t = peek();
      if (t.type === 'VAR') {
        next();
        return { type: 'var', name: t.value, start: t.pos, end: t.pos + 1 };
      }
      if (t.type === 'LP') {
        const lp = next();
        const expr = parseEquiv();
        if (peek().type !== 'RP') {
          throw { message: 'Не хватает закрывающей скобки «)».', pos: peek().pos };
        }
        const rp = next();
        expr.start = lp.pos;
        expr.end = rp.pos + 1;
        return expr;
      }
      const err = emptyOperandError();
      throw err;
    }

    let ast;
    try {
      ast = parseEquiv();
      if (peek().type !== 'END') {
        throw {
          message: 'Лишний символ ' + describe(peek()) + '. Проверьте расстановку операций и скобок.',
          pos: peek().pos
        };
      }
    } catch (err) {
      return {
        ok: false,
        error: err.message || 'Не удалось разобрать выражение.',
        pos: typeof err.pos === 'number' ? err.pos : 0
      };
    }

    return { ok: true, ast: ast };
  }

  function nodePrec(node) {
    if (!node) return 99;
    if (node.type === 'var') return 99;
    if (node.type === 'not') return PREC['¬'];
    return PREC[node.op];
  }

  /** Каноническая запись выражения с минимальным числом скобок. */
  function format(node) {
    if (node.type === 'var') return node.name;
    if (node.type === 'not') {
      const inner = format(node.child);
      return '¬' + (node.child.type === 'bin' ? '(' + inner + ')' : inner);
    }
    const p = PREC[node.op];
    let left = format(node.left);
    let right = format(node.right);
    if (nodePrec(node.left) < p) left = '(' + left + ')';
    if (nodePrec(node.right) < p) right = '(' + right + ')';
    else if (nodePrec(node.right) === p && !ASSOC[node.op]) right = '(' + right + ')';
    return left + node.op + right;
  }

  function addVariable(set, name) {
    set.add(name);
    return set;
  }

  function walk(node, seen, list, vars) {
    if (node.type === 'var') {
      addVariable(vars, node.name);
      return;
    }
    if (node.type === 'not') {
      walk(node.child, seen, list, vars);
    } else {
      walk(node.left, seen, list, vars);
      walk(node.right, seen, list, vars);
    }
    if (!node.key) node.key = format(node);
    if (!seen.has(node.key)) {
      seen.add(node.key);
      list.push(node);
    }
  }

  function computeNode(node, env, values) {
    if (node.type === 'var') return env[node.name] ? 1 : 0;
    function val(child) {
      return child.type === 'var' ? (env[child.name] ? 1 : 0) : values.get(child.key);
    }
    if (node.type === 'not') return 1 - val(node.child);
    const l = val(node.left);
    const r = val(node.right);
    switch (node.op) {
      case '∧': return l && r ? 1 : 0;
      case '∨': return l || r ? 1 : 0;
      case '⊕': return l !== r ? 1 : 0;
      case '→': return !l || r ? 1 : 0;
      case '↔': return l === r ? 1 : 0;
      default: throw new Error('Неизвестная операция: ' + node.op);
    }
  }

  /**
   * Главная функция: строит таблицу истинности.
   * options = { extraVariables: [], negate: false, showAll: true }
   */
  function buildTable(expression, options) {
    options = options || {};
    const parsed = parse(expression);
    if (!parsed.ok) return parsed;

    const extra = (options.extraVariables || [])
      .map(function (v) { return String(v).toUpperCase(); })
      .filter(function (v) { return /^[A-Z]$/.test(v); });
    const varsSet = new Set(extra);
    const seen = new Set();
    const allNodes = [];
    walk(parsed.ast, seen, allNodes, varsSet);

    // Выражение из одной переменной: узел-переменная тоже должен попасть в столбцы.
    if (parsed.ast.type === 'var') {
      if (!parsed.ast.key) parsed.ast.key = format(parsed.ast);
      if (allNodes.indexOf(parsed.ast) === -1) allNodes.push(parsed.ast);
    }

    const vars = Array.from(varsSet).sort();
    if (vars.length > MAX_VARS) {
      return {
        ok: false,
        error: 'Слишком много переменных: ' + vars.length + '. Максимум — ' + MAX_VARS + ' (256 строк).'
      };
    }

    const wrapper = options.negate ? { type: 'not', child: parsed.ast } : null;
    if (wrapper) wrapper.key = format(wrapper);

    let exprNodes;
    if (options.showAll === false) {
      exprNodes = allNodes.filter(function (n) {
        return n.type === 'not' || n === parsed.ast;
      });
      if (wrapper) exprNodes = exprNodes.concat([wrapper]);
    } else {
      exprNodes = allNodes.concat(wrapper ? [wrapper] : []);
    }

    // Убираем возможные повторы итогового столбца.
    const columnSeen = new Set();
    exprNodes = exprNodes.filter(function (n) {
      if (columnSeen.has(n.key)) return false;
      columnSeen.add(n.key);
      return true;
    });

    const columns = vars.map(function (name) {
      return { kind: 'var', label: name, key: 'var:' + name };
    }).concat(exprNodes.map(function (n, i) {
      return {
        kind: 'expr',
        label: n.key,
        key: 'expr:' + n.key,
        node: n,
        step: i + 1,
        isResult: wrapper ? n === wrapper : n === parsed.ast
      };
    }));

    const n = vars.length;
    const rowCount = Math.pow(2, n);
    const rows = [];
    const evalNodes = allNodes.concat(wrapper ? [wrapper] : []);
    let ones = 0;
    for (let row = 0; row < rowCount; row++) {
      const env = {};
      for (let j = 0; j < n; j++) {
        env[vars[j]] = (row >> (n - 1 - j)) & 1;
      }
      const values = new Map();
      evalNodes.forEach(function (node) {
        values.set(node.key || (node.key = format(node)), computeNode(node, env, values));
      });
      const cells = columns.map(function (col) {
        if (col.kind === 'var') return env[col.label];
        return values.get(col.node.key);
      });
      const result = cells[cells.length - 1];
      if (result === 1) ones++;
      rows.push({ cells: cells, assignment: env, result: result });
    }

    return {
      ok: true,
      ast: parsed.ast,
      expression: format(parsed.ast),
      variables: vars,
      columns: columns,
      rows: rows,
      ones: ones,
      total: rowCount,
      resultLabel: columns[columns.length - 1].label,
      type: ones === 0 ? 'contradiction' : ones === rowCount ? 'tautology' : 'satisfiable',
      negated: Boolean(wrapper),
      showAll: options.showAll !== false
    };
  }

  /** Список переменных выражения в алфавитном порядке. */
  function variablesOf(expression) {
    const parsed = parse(expression);
    if (!parsed.ok) return parsed;
    const set = new Set();
    (function collect(node) {
      if (node.type === 'var') { set.add(node.name); return; }
      if (node.type === 'not') collect(node.child);
      else { collect(node.left); collect(node.right); }
    })(parsed.ast);
    return { ok: true, variables: Array.from(set).sort() };
  }

  /** Значение выражения на одном наборе переменных (для тестов и примеров). */
  function evaluate(expression, assignment) {
    const parsed = parse(expression);
    if (!parsed.ok) return parsed;
    const values = new Map();
    function evalNode(node) {
      if (node.type === 'var') return assignment[node.name] ? 1 : 0;
      if (node.type === 'not') return 1 - evalNode(node.child);
      const l = evalNode(node.left);
      const r = evalNode(node.right);
      switch (node.op) {
        case '∧': return l && r ? 1 : 0;
        case '∨': return l || r ? 1 : 0;
        case '⊕': return l !== r ? 1 : 0;
        case '→': return !l || r ? 1 : 0;
        case '↔': return l === r ? 1 : 0;
        default: throw new Error('Неизвестная операция');
      }
    }
    const value = evalNode(parsed.ast);
    values.clear();
    return { ok: true, value: value, ast: parsed.ast };
  }

  function toCSV(table) {
    function cell(value) {
      const s = String(value);
      return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    const head = table.columns.map(function (c) { return cell(c.label); }).join(';');
    const body = table.rows.map(function (row) {
      return row.cells.map(cell).join(';');
    }).join('\r\n');
    return '\uFEFF' + head + '\r\n' + body + '\r\n';
  }

  function toTSV(table) {
    const head = table.columns.map(function (c) { return c.label; }).join('\t');
    const body = table.rows.map(function (row) { return row.cells.join('\t'); }).join('\n');
    return head + '\n' + body;
  }

  return {
    PREC: PREC,
    NAMES: NAMES,
    MAX_VARS: MAX_VARS,
    tokenize: tokenize,
    parse: parse,
    format: format,
    buildTable: buildTable,
    variablesOf: variablesOf,
    evaluate: evaluate,
    toCSV: toCSV,
    toTSV: toTSV
  };
});
