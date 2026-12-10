/*
 * math-editor.js — поле ввода логического выражения в школьной записи.
 * Внутри хранится обычная строка с ¬ (её понимает парсер), но на экране
 * отрицание рисуется горизонтальной чертой над операндом.
 * Выделение и правка работают через сопоставление видимых символов
 * и позиций исходной строки, поэтому черта не отрывается от выражения.
 */
(function (root) {
  'use strict';

  const Truth = root.TruthCore;
  if (!Truth) return;

  const OPS = '∧∨⊕→↔';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isFullyParenthesized(text) {
    if (text.length < 2 || text[0] !== '(' || text[text.length - 1] !== ')') return false;
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') {
        depth--;
        if (depth < 0) return false;
        if (depth === 0 && i < text.length - 1) return false;
      }
    }
    return depth === 0;
  }

  function collectNots(node, out) {
    if (!node) return;
    if (node.type === 'not') {
      out.push(node);
      collectNots(node.child, out);
    } else if (node.type === 'bin') {
      collectNots(node.left, out);
      collectNots(node.right, out);
    }
  }

  function MathEditor(element, options) {
    this.el = element;
    this.options = options || {};
    this.source = '';
    this.ast = null;
    this.notNodes = [];
    this.hidden = new Set();
    this.visibleToSource = [];
    this.sourceToVisible = [];
    this.lastSelection = { start: 0, end: 0 };
    this.undoStack = [];
    this.redoStack = [];
    this.pendingBar = null;
    this.pendingEl = null;
    this._destroyed = false;

    this._onBeforeInput = this._onBeforeInput.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onPaste = this._onPaste.bind(this);
    this._onCut = this._onCut.bind(this);
    this._onCopy = this._onCopy.bind(this);
    this._onDrop = this._onDrop.bind(this);
    this._onSelectionChange = this._onSelectionChange.bind(this);
    this._onFocus = this._onFocus.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onScroll = this._onScroll.bind(this);
    this._bind();
    this.setValue((options && options.value) || '', 0, 0, { record: false, focus: false, silent: true });
  }

  MathEditor.prototype._bind = function () {
    this.el.setAttribute('contenteditable', 'true');
    this.el.setAttribute('role', 'textbox');
    this.el.setAttribute('aria-multiline', 'false');
    this.el.setAttribute('spellcheck', 'false');
    this.el.addEventListener('beforeinput', this._onBeforeInput);
    this.el.addEventListener('keydown', this._onKeyDown);
    this.el.addEventListener('paste', this._onPaste);
    this.el.addEventListener('cut', this._onCut);
    this.el.addEventListener('copy', this._onCopy);
    this.el.addEventListener('drop', this._onDrop);
    this.el.addEventListener('focus', this._onFocus);
    this.el.addEventListener('blur', this._onBlur);
    this.el.addEventListener('scroll', this._onScroll);
    document.addEventListener('selectionchange', this._onSelectionChange);

    const host = this.el.parentElement;
    if (host) {
      this.pendingEl = document.createElement('span');
      this.pendingEl.className = 'bar-insert-hint';
      this.pendingEl.hidden = true;
      this.pendingEl.setAttribute('aria-hidden', 'true');
      this.pendingEl.innerHTML = '<span class="bar-insert-box">A</span>';
      host.appendChild(this.pendingEl);
    }
  };

  MathEditor.prototype.destroy = function () {
    this._destroyed = true;
    this.el.removeEventListener('beforeinput', this._onBeforeInput);
    this.el.removeEventListener('keydown', this._onKeyDown);
    this.el.removeEventListener('paste', this._onPaste);
    this.el.removeEventListener('cut', this._onCut);
    this.el.removeEventListener('copy', this._onCopy);
    this.el.removeEventListener('drop', this._onDrop);
    this.el.removeEventListener('focus', this._onFocus);
    this.el.removeEventListener('blur', this._onBlur);
    this.el.removeEventListener('scroll', this._onScroll);
    document.removeEventListener('selectionchange', this._onSelectionChange);
    if (this.pendingEl && this.pendingEl.parentNode) this.pendingEl.parentNode.removeChild(this.pendingEl);
  };

  MathEditor.prototype.getValue = function () {
    return this.source;
  };

  MathEditor.prototype.getAst = function () {
    return this.ast;
  };

  MathEditor.prototype.getNotNodes = function () {
    return this.notNodes.slice();
  };

  MathEditor.prototype._onFocus = function () {
    this.el.classList.add('is-focused');
  };

  MathEditor.prototype._onBlur = function () {
    this.el.classList.remove('is-focused');
    this._rememberSelection();
    this.cancelPendingBar(true);
  };

  MathEditor.prototype._onScroll = function () {
    this._positionPending();
  };

  MathEditor.prototype._onSelectionChange = function () {
    if (document.activeElement !== this.el) return;
    this._rememberSelection();
    if (this.pendingBar) {
      const sel = this.getSelection();
      if (sel.start !== this.pendingBar.at || sel.end !== this.pendingBar.at) {
        this.cancelPendingBar(true);
      }
    }
  };

  MathEditor.prototype._rememberSelection = function () {
    const selection = this.getSelection();
    if (selection) this.lastSelection = selection;
  };

  /** Видимое выделение в координатах текста редактора (без скрытых ¬). */
  MathEditor.prototype.getVisibleSelection = function () {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!this.el.contains(range.startContainer) || !this.el.contains(range.endContainer)) return null;

    const beforeStart = document.createRange();
    beforeStart.selectNodeContents(this.el);
    beforeStart.setEnd(range.startContainer, range.startOffset);
    const start = beforeStart.toString().length;

    const beforeEnd = document.createRange();
    beforeEnd.selectNodeContents(this.el);
    beforeEnd.setEnd(range.endContainer, range.endOffset);
    const end = beforeEnd.toString().length;

    return { start: start, end: end };
  };

  /** Выделение в координатах исходной строки (с ¬). */
  MathEditor.prototype.getSelection = function () {
    const visible = this.getVisibleSelection();
    if (!visible) return { start: this.lastSelection.start, end: this.lastSelection.end };
    const len = this.visibleToSource.length;
    const start = visible.start < len ? this.visibleToSource[visible.start] : this.source.length;
    let end = visible.end > 0 && len > 0
      ? this.visibleToSource[Math.min(visible.end, len) - 1] + 1
      : start;
    if (end < start) end = start;
    const result = { start: start, end: end };
    this.lastSelection = result;
    return result;
  };

  MathEditor.prototype._textPosition = function (offset) {
    const textNodes = [];
    const walker = document.createTreeWalker(this.el, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) textNodes.push(node);
    if (!textNodes.length) return { node: this.el, offset: 0 };

    let remaining = Math.max(0, offset);
    for (let i = 0; i < textNodes.length; i++) {
      const current = textNodes[i];
      const length = current.nodeValue.length;
      if (remaining <= length) return { node: current, offset: remaining };
      remaining -= length;
    }
    const last = textNodes[textNodes.length - 1];
    return { node: last, offset: last.nodeValue.length };
  };

  MathEditor.prototype.setSelection = function (start, end, focus) {
    const len = this.source.length;
    start = clamp(start == null ? 0 : start, 0, len);
    end = clamp(end == null ? start : end, 0, len);
    if (end < start) end = start;

    const visStart = this.sourceToVisible[start] == null ? 0 : this.sourceToVisible[start];
    const visEnd = this.sourceToVisible[end] == null ? visStart : this.sourceToVisible[end];

    this.lastSelection = { start: start, end: end };
    if (focus !== false) this.el.focus({ preventScroll: true });

    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    const startPos = this._textPosition(visStart);
    const endPos = this._textPosition(visEnd);
    try {
      range.setStart(startPos.node, startPos.offset);
      range.setEnd(endPos.node, endPos.offset);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (err) {
      /* пустой редактор или устаревший DOM — не критично */
    }
  };

  MathEditor.prototype._renderChar = function (ch) {
    if (ch === ' ' || ch === '\u00a0') return '&nbsp;';
    if (ch === '\n' || ch === '\r') return '&nbsp;';
    if (OPS.indexOf(ch) !== -1) return '<span class="math-op">' + esc(ch) + '</span>';
    if (ch === '(' || ch === ')') return '<span class="math-paren">' + esc(ch) + '</span>';
    return esc(ch);
  };

  MathEditor.prototype._buildDisplay = function () {
    const source = this.source;
    this.hidden = new Set();
    this.notNodes = [];
    const opens = new Map();
    const closes = new Map();

    if (this.ast) {
      collectNots(this.ast, this.notNodes);
      this.notNodes.forEach(function (node) {
        this.hidden.add(node.start);
        if (!opens.has(node.child.start)) opens.set(node.child.start, []);
        if (!closes.has(node.child.end)) closes.set(node.child.end, []);
        opens.get(node.child.start).push(node);
        closes.get(node.child.end).push(node);
      }, this);
    }

    opens.forEach(function (list) {
      list.sort(function (a, b) { return (b.child.end - b.child.start) - (a.child.end - a.child.start); });
    });
    closes.forEach(function (list) {
      list.sort(function (a, b) { return b.start - a.start; });
    });

    const visibleToSource = [];
    const sourceToVisible = new Array(source.length + 1);
    let html = '';
    let visible = 0;

    for (let i = 0; i <= source.length; i++) {
      if (i < source.length) {
        const opening = opens.get(i);
        if (opening) {
          opening.forEach(function (node) {
            const spoken = root.MathRender ? root.MathRender.spoken(node) : 'не';
            html += '<span class="math-neg" data-neg="1" aria-label="' + esc(spoken) + '">';
          });
        }

        if (this.hidden.has(i)) {
          sourceToVisible[i] = visible;
        } else {
          sourceToVisible[i] = visible;
          visibleToSource.push(i);
          html += this._renderChar(source[i]);
          visible++;
        }
      }

      const closing = closes.get(i + 1);
      if (closing) {
        closing.forEach(function () { html += '</span>'; });
      }
    }

    sourceToVisible[source.length] = visible;
    this.visibleToSource = visibleToSource;
    this.sourceToVisible = sourceToVisible;
    this.el.innerHTML = html;
    this.el.dataset.empty = source.length ? 'false' : 'true';
    this.el.classList.toggle('is-unparsed', Boolean(source && !this.ast));
  };

  MathEditor.prototype._parse = function (source) {
    const parsed = Truth.parse(source);
    this.ast = parsed.ok ? parsed.ast : null;
    return parsed;
  };

  MathEditor.prototype.render = function (source, selection, opts) {
    opts = opts || {};
    this.source = source;
    this._parse(source);
    this._buildDisplay();
    const sel = selection || this.lastSelection;
    this.setSelection(sel.start, sel.end, opts.focus !== false && document.activeElement === this.el);
    if (opts.focus === true) this.setSelection(sel.start, sel.end, true);
    if (this.options.onChange) this.options.onChange(source, this.ast);
  };

  MathEditor.prototype._pushUndo = function () {
    this.undoStack.push({ source: this.source, sel: this.getSelection() });
    if (this.undoStack.length > 150) this.undoStack.shift();
    this.redoStack.length = 0;
  };

  MathEditor.prototype.undo = function () {
    if (!this.undoStack.length) return false;
    this.redoStack.push({ source: this.source, sel: this.getSelection() });
    const prev = this.undoStack.pop();
    this.render(prev.source, prev.sel, { focus: true });
    return true;
  };

  MathEditor.prototype.redo = function () {
    if (!this.redoStack.length) return false;
    this.undoStack.push({ source: this.source, sel: this.getSelection() });
    const next = this.redoStack.pop();
    this.render(next.source, next.sel, { focus: true });
    return true;
  };

  MathEditor.prototype.replaceRange = function (start, end, text, selection, opts) {
    opts = opts || {};
    const len = this.source.length;
    start = clamp(start, 0, len);
    end = clamp(end, start, len);
    if (opts.record !== false) this._pushUndo();
    const next = this.source.slice(0, start) + text + this.source.slice(end);
    const sel = selection || { start: start + text.length, end: start + text.length };
    this.render(next, sel, { focus: opts.focus !== false });
    return { ok: true, source: next, selection: sel };
  };

  MathEditor.prototype.insertText = function (text) {
    if (!text) return;
    const clean = String(text).replace(/[\r\n\t]+/g, ' ');

    if (this.pendingBar) {
      const at = this.pendingBar.at;
      this.cancelPendingBar(true);
      if (/^[A-Za-z]$/.test(clean)) {
        this.replaceRange(at, at, '¬' + clean, { start: at + 2, end: at + 2 });
      } else if (clean.length > 1) {
        this.replaceRange(at, at, '¬(' + clean + ')', { start: at + 3 + clean.length, end: at + 3 + clean.length });
      } else {
        // Одиночный оператор или скобка не образуют отрицание: вставляем как есть.
        this.replaceRange(at, at, clean, { start: at + clean.length, end: at + clean.length });
      }
      if (this.options.onPendingApplied) this.options.onPendingApplied();
      return;
    }

    const sel = this.getSelection();
    this.replaceRange(sel.start, sel.end, clean, { start: sel.start + clean.length, end: sel.start + clean.length });
  };

  MathEditor.prototype.setValue = function (value, start, end, opts) {
    opts = opts || {};
    this.cancelPendingBar(true);
    value = String(value == null ? '' : value);
    if (start == null) start = value.length;
    if (end == null) end = start;
    this.source = value;
    this._parse(value);
    this._buildDisplay();
    this.lastSelection = { start: start, end: end };
    this.setSelection(start, end, opts.focus === true);
    if (opts.record) {
      this.undoStack.length = 0;
      this.redoStack.length = 0;
    }
    if (this.options.onChange && opts.silent !== true) this.options.onChange(value, this.ast);
  };

  MathEditor.prototype.focus = function () {
    this.el.focus({ preventScroll: true });
    this.setSelection(this.lastSelection.start, this.lastSelection.end, true);
  };

  MathEditor.prototype.startPendingBar = function () {
    const selection = this.getSelection();
    if (selection.start !== selection.end) return false;

    this.cancelPendingBar(true);
    if (document.activeElement !== this.el) this.el.focus({ preventScroll: true });
    const current = this.getSelection();
    const at = current.start === current.end ? current.start : this.source.length;
    this.setSelection(at, at, true);
    this.pendingBar = { at: at };
    this.el.classList.add('is-pending');
    if (this.pendingEl) {
      this.pendingEl.hidden = false;
      this._positionPending();
    }
    if (this.options.onPendingStart) this.options.onPendingStart(at);
    return true;
  };

  MathEditor.prototype.cancelPendingBar = function (silent) {
    if (!this.pendingBar) return;
    this.pendingBar = null;
    this.el.classList.remove('is-pending');
    if (this.pendingEl) this.pendingEl.hidden = true;
    if (!silent && this.options.onPendingCancel) this.options.onPendingCancel();
  };

  MathEditor.prototype._positionPending = function () {
    if (!this.pendingBar || !this.pendingEl || this.pendingEl.hidden) return;
    const host = this.el.parentElement;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();
    let left = null;
    let top = null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      if (this.el.contains(range.startContainer)) {
        const caret = range.cloneRange();
        caret.collapse(true);
        const rect = caret.getBoundingClientRect();
        if (rect && (rect.width || rect.height)) {
          left = rect.left - hostRect.left;
          top = rect.top - hostRect.top;
        }
      }
    }
    if (left == null) {
      left = this.el.offsetLeft + 10;
      top = this.el.offsetTop + 10;
    }
    this.pendingEl.style.left = Math.max(0, left) + 'px';
    this.pendingEl.style.top = Math.max(0, top - 2) + 'px';
  };

  MathEditor.prototype._delete = function (direction) {
    const sel = this.getSelection();
    if (sel.start !== sel.end) {
      this.replaceRange(sel.start, sel.end, '', { start: sel.start, end: sel.start });
      return;
    }
    if (direction === 'backward') {
      if (sel.start > 0) {
        this.replaceRange(sel.start - 1, sel.start, '', { start: sel.start - 1, end: sel.start - 1 });
      }
    } else if (sel.start < this.source.length) {
      this.replaceRange(sel.start, sel.start + 1, '', { start: sel.start, end: sel.start });
    }
  };

  MathEditor.prototype._onBeforeInput = function (event) {
    const type = event.inputType;
    const isInsert = type === 'insertText' || type === 'insertReplacementText' || type === 'insertCompositionText';
    if (this.pendingBar && !isInsert) {
      event.preventDefault();
      if (type === 'insertParagraph' || type === 'insertLineBreak') {
        this.cancelPendingBar(true);
        if (this.options.onEnter) this.options.onEnter();
      } else {
        this.cancelPendingBar();
      }
      return;
    }
    if (isInsert) {
      event.preventDefault();
      this.insertText(event.data || '');
      return;
    }
    if (type === 'deleteContentBackward' || type === 'deleteWordBackward' || type === 'deleteSoftLineBackward') {
      event.preventDefault();
      this._delete('backward');
      return;
    }
    if (type === 'deleteContentForward' || type === 'deleteWordForward' || type === 'deleteSoftLineForward') {
      event.preventDefault();
      this._delete('forward');
      return;
    }
    if (type === 'insertParagraph' || type === 'insertLineBreak') {
      event.preventDefault();
      if (this.options.onEnter) this.options.onEnter();
      return;
    }
    if (type === 'insertFromPaste' || type === 'insertFromDrop') {
      event.preventDefault();
      return;
    }
    if (type === 'historyUndo') {
      event.preventDefault();
      this.undo();
      return;
    }
    if (type === 'historyRedo') {
      event.preventDefault();
      this.redo();
      return;
    }
    // Не даём contenteditable менять DOM в обход модели.
    event.preventDefault();
  };

  MathEditor.prototype._onKeyDown = function (event) {
    if (event.key === 'Escape' && this.pendingBar) {
      event.preventDefault();
      this.cancelPendingBar();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.cancelPendingBar(true);
      if (this.options.onEnter) this.options.onEnter();
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.altKey && (event.key === 'z' || event.key === 'Z')) {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && !event.altKey && (event.key === 'y' || event.key === 'Y')) {
      event.preventDefault();
      this.redo();
    }
  };

  MathEditor.prototype._onPaste = function (event) {
    event.preventDefault();
    const data = event.clipboardData || window.clipboardData;
    if (!data) return;
    this.insertText(data.getData('text/plain') || '');
  };

  MathEditor.prototype._onCut = function (event) {
    const sel = this.getSelection();
    if (sel.start === sel.end) return;
    event.preventDefault();
    const payload = this._copyPayload(sel);
    if (event.clipboardData) event.clipboardData.setData('text/plain', payload.text);
    this.replaceRange(payload.start, payload.end, '', {
      start: payload.start,
      end: payload.start
    });
  };

  MathEditor.prototype._onCopy = function (event) {
    const sel = this.getSelection();
    if (sel.start === sel.end) return;
    event.preventDefault();
    const payload = this._copyPayload(sel);
    if (event.clipboardData) event.clipboardData.setData('text/plain', payload.text);
  };

  MathEditor.prototype._copyPayload = function (sel) {
    if (!this.ast) {
      return { text: this.source.slice(sel.start, sel.end), start: sel.start, end: sel.end };
    }
    const all = [];
    function walk(node) {
      if (!node) return;
      if (typeof node.start === 'number' && typeof node.end === 'number') all.push(node);
      if (node.type === 'not') walk(node.child);
      else if (node.type === 'bin') { walk(node.left); walk(node.right); }
    }
    walk(this.ast);

    const enclosingNots = all.filter(function (node) {
      return node.type === 'not' &&
        node.child.start <= sel.start &&
        node.child.end >= sel.end;
    }).sort(function (a, b) {
      return (b.end - b.start) - (a.end - a.start);
    });

    if (enclosingNots.length) {
      const node = enclosingNots[0];
      return { text: Truth.format(node), start: node.start, end: node.end };
    }

    let best = null;
    all.forEach(function (node) {
      if (node.start <= sel.start && node.end >= sel.end) {
        if (!best || (node.end - node.start) < (best.end - best.start)) best = node;
      }
    });
    if (best) {
      return {
        text: Truth.format(best),
        start: best.start,
        end: best.end
      };
    }
    return { text: this.source.slice(sel.start, sel.end), start: sel.start, end: sel.end };
  };

  MathEditor.prototype._onDrop = function (event) {
    event.preventDefault();
  };

  MathEditor.prototype.applyBar = function () {
    let sel = this.getSelection();
    if (sel.start === sel.end) {
      const started = this.startPendingBar();
      if (started) return { ok: true, pending: true };
      return { ok: false, error: 'Не удалось включить режим ввода отрицания.' };
    }
    this.cancelPendingBar(true);

    let start = sel.start;
    let end = sel.end;
    const segment = this.source.slice(start, end);
    const first = segment.search(/\S/);
    if (first === -1) return { ok: false, error: 'Сначала выделите букву или часть выражения.' };
    const last = segment.replace(/\s+$/, '').length;
    start += first;
    end = start + (last - first);

    const selected = this.source.slice(start, end);
    let replacement;
    let operandStart;
    if (/^[A-Za-z]$/.test(selected) || isFullyParenthesized(selected)) {
      replacement = '¬' + selected;
      operandStart = start + 1;
    } else {
      replacement = '¬(' + selected + ')';
      operandStart = start + 2;
    }
    const operandEnd = operandStart + selected.length;
    this.replaceRange(start, end, replacement, { start: operandStart, end: operandEnd });
    return { ok: true, source: this.source };
  };

  MathEditor.prototype.removeBar = function () {
    const sel = this.getSelection();
    if (sel.start === sel.end) {
      return { ok: false, error: 'Сначала выделите часть выражения с чертой.' };
    }
    if (!this.ast) return { ok: false, error: 'На выделенной части нет черты.' };

    const nodes = this.notNodes;
    if (!nodes.length) return { ok: false, error: 'На выделенной части нет черты.' };

    let targets = nodes.filter(function (node) {
      return node.child.start >= sel.start && node.child.end <= sel.end && node.child.end > node.child.start;
    });

    if (!targets.length) {
      const intersecting = nodes.filter(function (node) {
        return node.child.start < sel.end && node.child.end > sel.start;
      }).sort(function (a, b) {
        return (a.child.end - a.child.start) - (b.child.end - b.child.start);
      });
      if (intersecting.length) targets = [intersecting[0]];
    }

    if (!targets.length) return { ok: false, error: 'На выделенной части нет черты.' };

    const positions = Array.from(new Set(targets.map(function (node) { return node.start; })))
      .sort(function (a, b) { return a - b; });
    let next = this.source;
    for (let i = positions.length - 1; i >= 0; i--) {
      next = next.slice(0, positions[i]) + next.slice(positions[i] + 1);
    }
    const beforeStart = positions.filter(function (p) { return p < sel.start; }).length;
    const beforeEnd = positions.filter(function (p) { return p < sel.end; }).length;
    this._pushUndo();
    this.source = next;
    this._parse(next);
    this._buildDisplay();
    const nextSel = { start: sel.start - beforeStart, end: sel.end - beforeEnd };
    this.setSelection(nextSel.start, nextSel.end, true);
    if (this.options.onChange) this.options.onChange(next, this.ast);
    return { ok: true, source: next, removed: positions.length };
  };

  root.MathEditor = MathEditor;
})(typeof globalThis !== 'undefined' ? globalThis : this);
