/* Генератор таблиц истинности: редактор формулы, таблица, копирование, CSV. */
(function () {
  'use strict';

  const Truth = window.TruthCore;
  const Render = window.MathRender;
  const EditorClass = window.MathEditor;
  const UI = window.SiteUI;
  if (!Truth || !EditorClass) return;

  const editorEl = document.getElementById('exprInput');
  const buildBtn = document.getElementById('buildBtn');
  const clearBtn = document.getElementById('clearExprBtn');
  const negateWhole = document.getElementById('negateWhole');
  const showAll = document.getElementById('showAll');
  const addVarBtn = document.getElementById('addVarBtn');
  const varChips = document.getElementById('varChips');
  const errorBox = document.getElementById('exprError');
  const output = document.getElementById('truthOutput');
  const actions = document.getElementById('truthActions');
  const tableMeta = document.getElementById('tableMeta');
  const copyBtn = document.getElementById('copyTable');
  const csvBtn = document.getElementById('downloadCsv');
  const overlineBtn = document.getElementById('overlineBtn');
  const removeOverlineBtn = document.getElementById('removeOverlineBtn');
  const overlineHint = document.getElementById('overlineHint');
  const exprLabel = document.getElementById('exprLabel');

  let lastTable = null;
  let manualVars = new Set();
  let autoTimer = null;
  let hintTimer = null;

  function esc(value) { return UI ? UI.escapeHtml(value) : String(value); }
  function renderNode(node) { return Render ? Render.node(node) : esc(Truth.format(node)); }

  const editor = new EditorClass(editorEl, {
    value: '',
    onChange: handleEditorChange,
    onEnter: function () { build(true); },
    onPendingStart: function () {
      setHint('Введите букву — она получит черту сверху', 'success');
    },
    onPendingApplied: function () {
      setHint('Черта поставлена', 'success');
      clearTimeout(autoTimer);
      if (editor.getAst()) build(false);
    }
  });
  window.truthEditor = editor;
  if (exprLabel) exprLabel.addEventListener('click', function () { editor.focus(); });

  function setHint(message, type) {
    if (!overlineHint) return;
    clearTimeout(hintTimer);
    overlineHint.textContent = message;
    overlineHint.classList.toggle('is-error', type === 'error');
    overlineHint.classList.toggle('is-success', type === 'success');
    hintTimer = setTimeout(function () {
      overlineHint.textContent = 'Нажмите кнопку и введите букву — или выделите часть выражения';
      overlineHint.classList.remove('is-error', 'is-success');
    }, 3600);
  }

  function defaultEmpty() {
    const example = Render ? Render.expression('A ∨ ¬B ∨ ¬C') : null;
    const exampleHtml = example && example.ok
      ? '<span class="math">' + example.html + '</span>'
      : 'A ∨ B ∨ C';
    return '<div class="truth-empty">' +
      '<span class="empty-icon">A∨B</span>' +
      '<h3>Таблица появится здесь</h3>' +
      '<p>Введите выражение и нажмите «Построить». Чтобы поставить отрицание, нажмите «Черта над выражением» и введите букву — или выделите готовую часть выражения. Например: ' +
      exampleHtml + '.</p>' +
      '</div>';
  }

  function renderEmpty(message) {
    output.innerHTML = '<div class="truth-empty">' +
      '<span class="empty-icon">!</span>' +
      '<h3>Таблица не построена</h3>' +
      '<p>' + esc(message || 'Проверьте выражение и попробуйте снова.') + '</p>' +
      '</div>';
  }

  function showError(message, pos) {
    let text = message;
    if (typeof pos === 'number' && pos >= 0) text += ' Позиция: ' + (pos + 1) + '.';
    errorBox.textContent = text;
    errorBox.hidden = false;
    editorEl.classList.add('is-invalid');
    editorEl.setAttribute('aria-invalid', 'true');
    actions.hidden = true;
    lastTable = null;
    renderEmpty('Исправьте выражение — и таблица пересчитается заново.');
  }

  function hideError() {
    errorBox.hidden = true;
    editorEl.classList.remove('is-invalid');
    editorEl.removeAttribute('aria-invalid');
  }

  function activeVariables() {
    const raw = editor.getValue().trim();
    const parsed = raw ? Truth.variablesOf(raw) : { ok: true, variables: [] };
    const used = new Set(parsed.ok ? parsed.variables : []);
    const all = new Set(used);
    manualVars.forEach(function (v) { all.add(v); });
    return { used: used, all: Array.from(all).sort() };
  }

  function refreshChips() {
    if (!varChips) return;
    const info = activeVariables();
    if (!info.all.length) {
      varChips.innerHTML = '<span class="dim" style="font-size:.74rem">Переменные определяются из выражения</span>';
    } else {
      varChips.innerHTML = info.all.map(function (v) {
        const used = info.used.has(v);
        const manual = manualVars.has(v);
        const title = used
          ? 'Переменная используется в выражении'
          : 'Переменная добавлена вручную';
        const remove = manual && !used
          ? '<button class="remove" type="button" data-remove-var="' + v + '" aria-label="Убрать переменную ' + v + '" title="Убрать переменную">×</button>'
          : '';
        return '<span class="var-chip ' + (manual ? 'manual' : '') + '" title="' + title + '">' +
          v + (used ? '<span class="used-mark">•</span>' : '') + remove + '</span>';
      }).join('');
      varChips.querySelectorAll('[data-remove-var]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          manualVars.delete(btn.dataset.removeVar);
          refreshChips();
          if (lastTable) build();
        });
      });
    }

    const alphabet = 'ABCDEFGH';
    const free = alphabet.split('').filter(function (v) { return info.all.indexOf(v) === -1; });
    addVarBtn.disabled = info.all.length >= Truth.MAX_VARS || free.length === 0;
    addVarBtn.title = addVarBtn.disabled
      ? 'Все восемь переменных уже задействованы'
      : 'Добавить переменную ' + free[0];
  }

  function typeInfo(table) {
    if (table.type === 'tautology') {
      return { text: 'Тавтология: истинно во всех строках', cls: 'tautology' };
    }
    if (table.type === 'contradiction') {
      return { text: 'Противоречие: ложно во всех строках', cls: 'contradiction' };
    }
    return { text: 'Выполнимое выражение', cls: 'satisfiable' };
  }

  function renderTable(table) {
    const type = typeInfo(table);
    const exprColumns = table.columns.filter(function (c) { return c.kind === 'expr'; });

    let html = '<div class="truth-result">';
    html += '<div class="truth-summary">' +
      '<span class="expr">' + renderNode(table.ast) + '</span>' +
      (table.negated ? '<span class="badge">итог: отрицание выражения</span>' : '') +
      '<span class="meta">' + table.variables.length + ' перем. · ' + table.total + ' строк · ' +
      exprColumns.length + ' ' + (exprColumns.length === 1 ? 'действие' : 'действий') + '</span>' +
      '</div>';

    html += '<div class="order-list" aria-label="Порядок вычисления">';
    exprColumns.forEach(function (col) {
      html += '<span class="order-item' + (col.isResult ? ' result' : '') + '">' +
        '<span class="step">' + col.step + '</span>' + renderNode(col.node) + '</span>';
    });
    html += '</div>';

    if (table.columns.length > 5) {
      html += '<p class="truth-scroll-note">Прокрутите таблицу по горизонтали →</p>';
    }

    const lastColumn = table.columns[table.columns.length - 1];
    const tableLabel = Render ? Render.spoken(lastColumn.node) : lastColumn.label;
    html += '<div class="table-wrap truth-table-wrap"><table class="truth-table" aria-label="Таблица истинности для выражения ' +
      esc(tableLabel) + '">';
    html += '<thead><tr><th class="row-num" scope="col">#</th>';
    table.columns.forEach(function (col) {
      const cls = col.kind === 'var' ? 'var-col' : (col.isResult ? 'result-col' : '');
      const aria = col.kind === 'var'
        ? col.label
        : (Render ? Render.spoken(col.node) : col.label);
      html += '<th class="' + cls + '" scope="col" aria-label="' + esc(aria) + '">';
      if (col.kind === 'expr') html += '<span class="col-step">' + col.step + '</span>';
      html += '<span class="col-label">' + (col.kind === 'var' ? esc(col.label) : renderNode(col.node)) + '</span>';
      if (col.isResult) html += '<span class="col-note">итог</span>';
      html += '</th>';
    });
    html += '</tr></thead><tbody>';

    table.rows.forEach(function (row, index) {
      html += '<tr><td class="row-num">' + (index + 1) + '</td>';
      row.cells.forEach(function (cell, ci) {
        const col = table.columns[ci];
        let cls = col.kind === 'var' ? 'var-cell' : (cell ? 'one' : 'zero');
        if (col.isResult) cls += ' result-cell';
        html += '<td class="' + cls + '">' + cell + '</td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div>';

    html += '<div class="truth-footer">' +
      '<span>Результат: <span class="mono result-math">' + renderNode(lastColumn.node) + '</span></span>' +
      '<span class="type ' + type.cls + '">' + type.text + '</span>' +
      '<span class="scroll-hint">Таблица прокручивается →</span>' +
      '</div>';
    html += '<p class="lead-note" style="margin:0">Функция истинна в <strong>' + table.ones +
      '</strong> из ' + table.total + ' строк. Все значения получены вычислением выражения, без ручной подстановки.</p>';
    html += '</div>';

    output.innerHTML = html;
    actions.hidden = false;
    tableMeta.textContent = 'Переменные: ' + table.variables.join(', ') +
      ' · строк: ' + table.total + ' · действий: ' + exprColumns.length;
  }

  function handleEditorChange(source, ast) {
    hideError();
    refreshChips();
    clearTimeout(autoTimer);
    if (!source.trim() || !ast) return;
    autoTimer = setTimeout(function () { build(false); }, 650);
  }

  function build(scrollToTable) {
    clearTimeout(autoTimer);
    const raw = editor.getValue().trim();
    if (!raw) {
      showError('Введите логическое выражение, например A ∨ B ∨ C.', -1);
      refreshChips();
      editor.focus();
      return;
    }
    const table = Truth.buildTable(raw, {
      extraVariables: Array.from(manualVars),
      negate: negateWhole.checked,
      showAll: showAll.checked
    });
    if (!table.ok) {
      showError(table.error, table.pos);
      refreshChips();
      return;
    }
    hideError();
    lastTable = table;
    renderTable(table);
    refreshChips();
    if (scrollToTable && window.matchMedia && window.matchMedia('(max-width: 920px)').matches) {
      output.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  buildBtn.addEventListener('click', function () { build(true); });

  clearBtn.addEventListener('click', function () {
    clearTimeout(autoTimer);
    editor.setValue('', 0, 0, { record: true, focus: true });
    manualVars.clear();
    negateWhole.checked = false;
    showAll.checked = true;
    hideError();
    lastTable = null;
    actions.hidden = true;
    output.innerHTML = defaultEmpty();
    refreshChips();
    setHint('Сначала выделите букву или часть выражения');
    editor.focus();
  });

  negateWhole.addEventListener('change', function () {
    if (lastTable || (editor.getValue().trim() && editor.getAst())) build(false);
  });
  showAll.addEventListener('change', function () {
    if (lastTable || (editor.getValue().trim() && editor.getAst())) build(false);
  });

  addVarBtn.addEventListener('click', function () {
    const info = activeVariables();
    const free = 'ABCDEFGH'.split('').filter(function (v) { return info.all.indexOf(v) === -1; });
    if (!free.length || info.all.length >= Truth.MAX_VARS) {
      UI.toast('Все восемь переменных уже добавлены', 'error');
      return;
    }
    manualVars.add(free[0]);
    refreshChips();
    if (lastTable || editor.getValue().trim()) build(false);
    else UI.toast('Переменная ' + free[0] + ' добавлена. Введите выражение.');
  });

  document.querySelectorAll('[data-insert]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editor.insertText(btn.dataset.insert);
      editor.focus();
    });
  });
  document.querySelectorAll('[data-insert-var]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editor.insertText(btn.dataset.insertVar);
      editor.focus();
    });
  });

  if (overlineBtn) {
    overlineBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    overlineBtn.addEventListener('click', function () {
      const res = editor.applyBar();
      if (res.pending) {
        setHint('Введите букву — она получит черту сверху', 'success');
        return;
      }
      if (!res.ok) {
        setHint(res.error, 'error');
        UI.toast(res.error, 'error');
        editor.focus();
        return;
      }
      setHint('Черта поставлена над выделенной частью', 'success');
      clearTimeout(autoTimer);
      if (editor.getAst()) build(false);
      editor.focus();
    });
  }

  if (removeOverlineBtn) {
    removeOverlineBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    removeOverlineBtn.addEventListener('click', function () {
      const res = editor.removeBar();
      if (!res.ok) {
        setHint(res.error, 'error');
        UI.toast(res.error, 'error');
        editor.focus();
        return;
      }
      setHint('Черта снята', 'success');
      clearTimeout(autoTimer);
      if (editor.getAst()) build(false);
      editor.focus();
    });
  }

  document.querySelectorAll('.preset-chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      const expr = chip.dataset.expr;
      negateWhole.checked = chip.dataset.negate === '1';
      showAll.checked = chip.dataset.showall !== '0';
      manualVars.clear();
      editor.setValue(expr, expr.length, expr.length, { record: true, focus: false });
      build(true);
      editor.focus();
    });
  });

  copyBtn.addEventListener('click', async function () {
    if (!lastTable) { UI.toast('Сначала постройте таблицу', 'error'); return; }
    const ok = await UI.copyText(Truth.toTSV(lastTable));
    UI.toast(ok ? 'Таблица скопирована — можно вставить в Excel или Google Таблицы' : 'Не удалось скопировать таблицу', ok ? '' : 'error');
  });

  csvBtn.addEventListener('click', function () {
    if (!lastTable) { UI.toast('Сначала постройте таблицу', 'error'); return; }
    const csv = Truth.toCSV(lastTable);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'truth-table_' + (lastTable.variables.join('') || 'table') +
      (lastTable.negated ? '_neg' : '') + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    UI.toast('CSV-файл скачан');
  });

  // Восстановление из адресной строки: ?expr=...&negate=1&showall=0
  (function init() {
    refreshChips();
    const params = new URLSearchParams(location.search);
    const expr = params.get('expr');
    if (expr) {
      if (params.get('negate') === '1') negateWhole.checked = true;
      if (params.get('showall') === '0') showAll.checked = false;
      editor.setValue(expr, expr.length, expr.length, { record: false, focus: false });
      build(false);
    }
  })();
})();
