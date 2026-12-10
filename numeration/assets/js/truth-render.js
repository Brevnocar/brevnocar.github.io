/*
 * truth-render.js — отображение логических выражений в школьной записи.
 * Отрицание рисуется горизонтальной чертой над операндом, а не символом ¬.
 * Рендер строится по AST, поэтому черта всегда соответствует реальной
 * операции отрицания, а не является декоративной.
 */
(function (root) {
  'use strict';

  const Truth = root.TruthCore;
  if (!Truth) return;

  const PREC = { '¬': 6, '∧': 5, '⊕': 4, '∨': 3, '→': 2, '↔': 1 };
  const ASSOC = { '∧': true, '∨': true, '⊕': true, '→': false, '↔': false };
  const WORDS = {
    '∧': 'и',
    '∨': 'или',
    '⊕': 'исключающее или',
    '→': 'импликация',
    '↔': 'эквивалентность'
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function nodePrec(node) {
    if (!node) return 99;
    if (node.type === 'var') return 99;
    if (node.type === 'not') return PREC['¬'];
    return PREC[node.op];
  }

  function render(node) {
    if (!node) return '';
    if (node.type === 'var') return esc(node.name);

    if (node.type === 'not') {
      let inner = render(node.child);
      if (node.child.type === 'bin') {
        inner = '<span class="math-paren">(</span>' + inner + '<span class="math-paren">)</span>';
      }
      return '<span class="math-neg" data-neg="1" aria-label="' + esc(spoken(node)) + '">' + inner + '</span>';
    }

    let left = render(node.left);
    let right = render(node.right);
    const p = PREC[node.op];
    if (nodePrec(node.left) < p) {
      left = '<span class="math-paren">(</span>' + left + '<span class="math-paren">)</span>';
    }
    if (nodePrec(node.right) < p ||
        (nodePrec(node.right) === p && !ASSOC[node.op])) {
      right = '<span class="math-paren">(</span>' + right + '<span class="math-paren">)</span>';
    }
    return left + '<span class="math-op">' + node.op + '</span>' + right;
  }

  function spoken(node) {
    if (!node) return '';
    if (node.type === 'var') return node.name;
    if (node.type === 'not') {
      const child = spoken(node.child);
      return 'не ' + (node.child.type === 'bin' ? '(' + child + ')' : child);
    }
    return spoken(node.left) + ' ' + WORDS[node.op] + ' ' + spoken(node.right);
  }

  /**
   * Разбирает строку и возвращает HTML в школьной записи.
   * {ok:true, html, ast, text} или {ok:false, error, pos}
   */
  function expression(source) {
    const parsed = Truth.parse(source);
    if (!parsed.ok) return parsed;
    return {
      ok: true,
      html: render(parsed.ast),
      ast: parsed.ast,
      text: spoken(parsed.ast)
    };
  }

  /** Заменяет содержимое элементов [data-logic-expr] на запись с чертой. */
  function enhance(scope) {
    const box = scope || document;
    box.querySelectorAll('[data-logic-expr]').forEach(function (el) {
      const source = el.getAttribute('data-logic-expr');
      if (!source) return;
      const result = expression(source);
      if (!result.ok) return;
      el.innerHTML = result.html;
      el.setAttribute('aria-label', result.text);
      el.classList.add('math-rendered');
    });
  }

  root.MathRender = {
    node: render,
    expression: expression,
    spoken: spoken,
    enhance: enhance
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { enhance(); });
  } else {
    enhance();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
