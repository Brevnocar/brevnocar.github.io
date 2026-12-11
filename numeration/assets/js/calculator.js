/* Калькулятор систем счисления. Логика перевода — в base-core.js. */
(function () {
  'use strict';

  const core = window.BaseCore;
  if (!core) return;

  const BASE_INFO = {
    2: { name: 'двоичная', alphabet: 'цифры 0–1' },
    8: { name: 'восьмеричная', alphabet: 'цифры 0–7' },
    10: { name: 'десятичная', alphabet: 'цифры 0–9' },
    16: { name: 'шестнадцатеричная', alphabet: '0–9 и A–F' }
  };

  const EXAMPLES = {
    2: ['1011', '110101', '11111111'],
    8: ['257', '472', '735'],
    10: ['25', '425', '2026'],
    16: ['2F', '1A3', '7EA']
  };

  const input = document.getElementById('calcInput');
  const errorBox = document.getElementById('calcError');
  const result = document.getElementById('calcResult');
  const resultLabel = document.getElementById('calcResultLabel');
  const resultBase = document.getElementById('calcResultBase');
  const decimal = document.getElementById('calcDecimal');
  const verify = document.getElementById('calcVerify');
  const path = document.getElementById('calcPath');
  const fromAlphabet = document.getElementById('fromAlphabet');
  const toAlphabet = document.getElementById('toAlphabet');
  const examples = document.getElementById('calcExamples');
  const workSource = document.getElementById('workSource');
  const workTarget = document.getElementById('workTarget');
  const workCheck = document.getElementById('workCheck');
  const copyButton = document.getElementById('calcCopy');
  const linkButton = document.getElementById('calcLink');
  const swapButton = document.getElementById('calcSwap');

  const state = { from: 10, to: 2, raw: '25' };
  let lastValid = null;

  function pad(value, length) {
    return String(value).padStart(length, '0');
  }

  function display(value) {
    return String(value).replace('-', '−');
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function parseFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const from = Number(params.get('from'));
      const to = Number(params.get('to'));
      const value = params.get('value');
      if (BASE_INFO[from]) state.from = from;
      if (BASE_INFO[to]) state.to = to;
      if (value !== null && value !== '') state.raw = value;
    } catch (err) { /* ignore */ }
  }

  function syncUrl() {
    try {
      const params = new URLSearchParams();
      params.set('from', String(state.from));
      params.set('to', String(state.to));
      params.set('value', state.raw);
      history.replaceState(null, '', window.location.pathname + '?' + params.toString());
    } catch (err) { /* file:// или запрет history */ }
  }

  function updateButtons() {
    document.querySelectorAll('.base-switch').forEach(function (group) {
      const role = group.getAttribute('data-role');
      group.querySelectorAll('button[data-base]').forEach(function (button) {
        const active = Number(button.getAttribute('data-base')) === state[role];
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
    fromAlphabet.textContent = BASE_INFO[state.from].alphabet;
    toAlphabet.textContent = BASE_INFO[state.to].alphabet;
    input.placeholder = 'Например, ' + (EXAMPLES[state.from] || ['25'])[0];
    path.textContent = state.from + ' → ' + state.to;
  }

  function renderExamples() {
    const list = EXAMPLES[state.from] || [];
    examples.replaceChildren();
    const label = document.createElement('span');
    label.textContent = 'Примеры:';
    examples.appendChild(label);
    list.forEach(function (value) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = value;
      button.addEventListener('click', function () {
        input.value = value;
        state.raw = value;
        recalc();
        input.focus();
      });
      examples.appendChild(button);
    });
  }

  function emptyWork(block, title, text) {
    block.innerHTML = '<span class="work-kicker">' + title + '</span><h3>' + text + '</h3><p class="work-empty">Нет данных для этого шага.</p>';
  }

  function renderSource(value, parsed) {
    const kicker = 'Шаг 1 · разложение';
    if (state.from === 10) {
      workSource.innerHTML =
        '<span class="work-kicker">' + kicker + '</span>' +
        '<h3>Откуда в десятичную</h3>' +
        '<p class="work-empty">Число уже десятичное: <b>' + escapeHtml(display(value.toString())) + '₁₀</b>. Разложение не требуется — это исходная запись.</p>';
      return;
    }

    const ex = core.expansion(value, state.from);
    const terms = ex.terms.map(function (term) {
      return '<div class="work-line"><span>' + term.digit + ' · ' + state.from + '<sup>' + term.power + '</sup></span><b>' + term.term.toString() + '</b></div>';
    }).join('');

    workSource.innerHTML =
      '<span class="work-kicker">' + kicker + '</span>' +
      '<h3>Откуда в десятичную</h3>' +
      '<div class="work-line"><span>Разряды</span><b>' + ex.terms.map(function (t) { return t.digit; }).join(' · ') + '</b></div>' +
      terms +
      '<p class="work-result">Сумма: <b>' + (ex.negative ? '−' : '') + escapeHtml(display(value < 0n ? (-value).toString() : value.toString())) + '₁₀</b></p>';
  }

  function renderTarget(value) {
    const kicker = 'Шаг 2 · деление';
    if (state.to === 10) {
      workTarget.innerHTML =
        '<span class="work-kicker">' + kicker + '</span>' +
        '<h3>Из десятичной дальше</h3>' +
        '<p class="work-empty">Результат уже десятичный: <b>' + escapeHtml(display(value.toString())) + '₁₀</b>. Деление не нужно.</p>';
      return;
    }

    const rows = core.divisionSteps(value, state.to);
    const lines = rows.map(function (row) {
      return '<div class="work-line"><span>' + row.dividend.toString() + ' ÷ ' + state.to + ' = ' + row.quotient.toString() + '</span><span class="rem">ост. ' + row.remainder.toString() + ' (' + row.digit + ')</span></div>';
    }).join('');

    workTarget.innerHTML =
      '<span class="work-kicker">' + kicker + '</span>' +
      '<h3>Из десятичной дальше</h3>' + lines +
      '<p class="work-result">Остатки снизу вверх: <b>' + escapeHtml(core.toBase(value, state.to)) + '₍' + state.to + '₎</b></p>';
  }

  function renderCheck(value, parsed, output) {
    let extra = '';
    const from = state.from;
    const to = state.to;
    const direct =
      (from === 2 && (to === 8 || to === 16)) ||
      (to === 2 && (from === 8 || from === 16));

    if (direct) {
      const abs = value < 0n ? -value : value;
      const digits = core.toBase(abs, from);
      const grouping = core.directGrouping(digits, from, to);
      const groups = grouping.groups.map(function (group) {
        if (group.bits) {
          return '<span>' + group.source + '<b>' + group.bits + '</b></span>';
        }
        return '<span>' + group.source + '<b>' + group.digit + '</b></span>';
      }).join('');
      extra =
        '<p class="work-result">Быстрый путь: ' + (from === 2 ? 'группы по ' + grouping.size + ' бита' : 'каждая цифра → ' + grouping.size + ' бита') + '</p>' +
        '<div class="group-bits">' + groups + '</div>';
    }

    const back = core.parseNumber(output, to);
    const ok = back.ok && back.value === value;
    workCheck.innerHTML =
      '<span class="work-kicker">Шаг 3 · проверка</span>' +
      '<h3>Обратный перевод</h3>' +
      '<p class="work-empty">' + (ok
        ? 'Проверка пройдена: <b>' + escapeHtml(core.toBase(value, to)) + '₍' + to + '₎ = ' + escapeHtml(display(value.toString())) + '₁₀</b>.'
        : 'Не удалось проверить результат.') + '</p>' + extra;
  }

  function recalc() {
    state.raw = input.value;
    const parsed = core.parseNumber(state.raw, state.from);
    updateButtons();
    renderExamples();
    syncUrl();

    if (!parsed.ok) {
      lastValid = null;
      input.setAttribute('aria-invalid', 'true');
      copyButton.disabled = true;
      errorBox.textContent = parsed.error;
      result.textContent = '—';
      resultLabel.textContent = BASE_INFO[state.to].name + ' запись';
      resultBase.textContent = 'Основание ' + state.to + ' · ' + BASE_INFO[state.to].name + ' система';
      decimal.textContent = '—';
      verify.textContent = '';
      emptyWork(workSource, 'Шаг 1 · разложение', 'Откуда в десятичную');
      emptyWork(workTarget, 'Шаг 2 · деление', 'Из десятичной дальше');
      emptyWork(workCheck, 'Шаг 3 · проверка', 'Обратный перевод');
      return;
    }

    errorBox.textContent = '';
    input.setAttribute('aria-invalid', 'false');
    copyButton.disabled = false;
    lastValid = { value: parsed.value, output: core.toBase(parsed.value, state.to) };
    result.textContent = display(lastValid.output);
    resultLabel.textContent = BASE_INFO[state.to].name + ' запись';
    resultBase.textContent = 'Основание ' + state.to + ' · ' + BASE_INFO[state.to].name + ' система';
    decimal.textContent = display(parsed.value.toString());
    verify.textContent = 'Проверка: ' + display(core.toBase(parsed.value, state.to)) + '₍' + state.to + '₎ = ' + display(parsed.value.toString()) + '₁₀';
    renderSource(parsed.value, parsed);
    renderTarget(parsed.value);
    renderCheck(parsed.value, parsed, lastValid.output);
  }

  document.querySelectorAll('.base-switch button[data-base]').forEach(function (button) {
    button.addEventListener('click', function () {
      const group = button.closest('.base-switch');
      const role = group.getAttribute('data-role');
      state[role] = Number(button.getAttribute('data-base'));
      recalc();
    });
  });

  input.addEventListener('input', recalc);

  document.getElementById('calcForm').addEventListener('submit', function (event) {
    event.preventDefault();
    recalc();
  });

  swapButton.addEventListener('click', function () {
    const previous = state.from;
    state.from = state.to;
    state.to = previous;
    if (lastValid) input.value = lastValid.output;
    state.raw = input.value;
    recalc();
  });

  copyButton.addEventListener('click', async function () {
    if (!lastValid) return;
    if (window.SiteUI && window.SiteUI.copyText) {
      const ok = await window.SiteUI.copyText(lastValid.output);
      window.SiteUI.toast(ok ? 'Число скопировано' : 'Не удалось скопировать', ok ? 'ok' : 'error');
    }
  });

  linkButton.addEventListener('click', async function () {
    const url = window.location.href;
    if (window.SiteUI && window.SiteUI.copyText) {
      const ok = await window.SiteUI.copyText(url);
      window.SiteUI.toast(ok ? 'Ссылка скопирована' : 'Не удалось скопировать', ok ? 'ok' : 'error');
    }
  });

  parseFromUrl();
  input.value = state.raw;
  recalc();
})();
