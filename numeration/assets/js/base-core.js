/*
 * base-core.js — математическое ядро проекта «Системы счисления».
 * Работает и в браузере (window.BaseCore), и в Node.js (module.exports).
 * Все вычисления выполняются на BigInt, поэтому точны для любых целых чисел.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BaseCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const BASES = [2, 8, 10, 16];
  const BASE_NAMES = {
    2: 'двоичная',
    8: 'восьмеричная',
    10: 'десятичная',
    16: 'шестнадцатеричная'
  };

  function digitValue(ch) {
    return DIGITS.indexOf(String(ch).toUpperCase());
  }

  function normalizeInput(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[\s\u00a0_]/g, '')
      .toUpperCase();
  }

  function describeAlphabet(base) {
    if (base <= 10) return '0–' + (base - 1);
    return '0–9 и A–' + DIGITS[base - 1];
  }

  /**
   * Разбирает строку в системе счисления base.
   * Возвращает {ok, value, clean, negative, base} либо {ok:false, error}.
   */
  function parseNumber(raw, base) {
    base = Number(base);
    if (!Number.isInteger(base) || base < 2 || base > 36) {
      return { ok: false, error: 'Неподдерживаемое основание системы счисления.' };
    }
    let s = normalizeInput(raw);
    if (!s) return { ok: false, error: 'Введите число — поле пустое.' };

    let negative = false;
    if (s[0] === '-' || s[0] === '−') {
      negative = true;
      s = s.slice(1);
      if (!s) return { ok: false, error: 'После знака «−» нет цифр.' };
    }
    if (s === '0' || /^0+$/.test(s)) {
      return { ok: true, value: 0n, clean: '0', negative: false, base: base };
    }

    for (let i = 0; i < s.length; i++) {
      const d = digitValue(s[i]);
      if (d < 0 || d >= base) {
        return {
          ok: false,
          error:
            'Символ «' + s[i] + '» не является цифрой ' + base +
            '-й системы. Допустимы цифры ' + describeAlphabet(base) + '.'
        };
      }
    }

    if (s.length > 120) {
      return { ok: false, error: 'Слишком длинное число: максимум 120 цифр.' };
    }

    let value = 0n;
    const b = BigInt(base);
    for (let i = 0; i < s.length; i++) {
      value = value * b + BigInt(digitValue(s[i]));
    }
    if (negative) value = -value;
    return { ok: true, value: value, clean: s, negative: negative, base: base };
  }

  /** Переводит целое BigInt в строку в системе base (A–Z для цифр > 9). */
  function toBase(value, base) {
    base = Number(base);
    if (!Number.isInteger(base) || base < 2 || base > 36) {
      throw new Error('Неподдерживаемое основание: ' + base);
    }
    let v = typeof value === 'bigint' ? value : BigInt(value);
    if (v === 0n) return '0';
    const negative = v < 0n;
    if (negative) v = -v;
    const b = BigInt(base);
    let out = '';
    while (v > 0n) {
      out = DIGITS[Number(v % b)] + out;
      v = v / b;
    }
    return (negative ? '-' : '') + out;
  }

  /** Строка цифр без ведущих нулей (для группировки двоичных разрядов). */
  function stripLeadingZeros(s) {
    return s.replace(/^0+(?=.)/, '');
  }

  /**
   * Таблица последовательного деления для перевода |value| в base.
   * Строки идут от старшего делимого к нулю — как в школьной тетради.
   */
  function divisionSteps(value, base) {
    let v = typeof value === 'bigint' ? value : BigInt(value);
    if (v < 0n) v = -v;
    const b = BigInt(base);
    const rows = [];
    if (v === 0n) {
      rows.push({ dividend: 0n, divisor: b, quotient: 0n, remainder: 0n, digit: '0' });
      return rows;
    }
    while (v > 0n) {
      const q = v / b;
      const r = v % b;
      rows.push({
        dividend: v,
        divisor: b,
        quotient: q,
        remainder: r,
        digit: DIGITS[Number(r)]
      });
      v = q;
    }
    return rows;
  }

  /**
   * Разложение числа по степеням основания.
   * {digits, terms:[{digit, digitValue, power, term}], negative}
   */
  function expansion(value, base) {
    let v = typeof value === 'bigint' ? value : BigInt(value);
    const negative = v < 0n;
    if (negative) v = -v;
    const digits = toBase(v, base);
    const b = BigInt(base);
    const terms = [];
    for (let i = 0; i < digits.length; i++) {
      const power = digits.length - 1 - i;
      const dv = digitValue(digits[i]);
      terms.push({
        digit: digits[i],
        digitValue: dv,
        power: power,
        term: BigInt(dv) * (b ** BigInt(power))
      });
    }
    return { digits: digits, terms: terms, negative: negative };
  }

  /** Степени основания от 0 до length-1 (для подсказок). */
  function powers(base, length) {
    const b = BigInt(base);
    const out = [];
    for (let i = 0; i < length; i++) out.push(b ** BigInt(i));
    return out;
  }

  /**
   * Прямой перевод между двоичной, восьмеричной и шестнадцатеричной
   * через триады (3 бита) и тетрады (4 бита).
   */
  function directGrouping(digits, fromBase, toBase) {
    if (fromBase === 2) {
      const size = toBase === 8 ? 3 : 4;
      const pad = (size - (digits.length % size)) % size;
      const padded = '0'.repeat(pad) + digits;
      const chunks = padded.match(new RegExp('.{1,' + size + '}', 'g')) || ['0'];
      const groups = chunks.map(function (bits) {
        return {
          source: bits,
          value: parseInt(bits, 2),
          digit: DIGITS[parseInt(bits, 2)]
        };
      });
      return {
        mode: 'binary-to',
        size: size,
        groups: groups,
        result: stripLeadingZeros(groups.map(function (g) { return g.digit; }).join(''))
      };
    }
    const size = fromBase === 8 ? 3 : 4;
    const chars = String(digits).split('');
    const groups = chars.map(function (ch) {
      return {
        source: ch,
        bits: digitValue(ch).toString(2).padStart(size, '0'),
        value: digitValue(ch)
      };
    });
    return {
      mode: 'to-binary',
      size: size,
      groups: groups,
      result: stripLeadingZeros(groups.map(function (g) { return g.bits; }).join(''))
    };
  }

  /** Группирует длинную строку цифр для аккуратного вывода. */
  function groupDigits(str, size) {
    if (!size || size < 1) return str;
    const sign = str[0] === '-' ? '-' : '';
    const body = sign ? str.slice(1) : str;
    const parts = [];
    for (let i = body.length; i > 0; i -= size) {
      parts.unshift(body.slice(Math.max(0, i - size), i));
    }
    return sign + parts.join('\u2009');
  }

  /** Все системы, поддерживаемые в проекте. */
  function parseAny(raw, base) {
    return parseNumber(raw, base);
  }

  return {
    DIGITS: DIGITS,
    BASES: BASES,
    BASE_NAMES: BASE_NAMES,
    digitValue: digitValue,
    normalizeInput: normalizeInput,
    describeAlphabet: describeAlphabet,
    parseNumber: parseNumber,
    parseAny: parseAny,
    toBase: toBase,
    stripLeadingZeros: stripLeadingZeros,
    divisionSteps: divisionSteps,
    expansion: expansion,
    powers: powers,
    directGrouping: directGrouping,
    groupDigits: groupDigits
  };
});
