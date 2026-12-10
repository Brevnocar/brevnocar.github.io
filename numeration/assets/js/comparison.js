/* Заполняет единственную сравнительную таблицу на странице реферата. */
(function () {
  'use strict';

  const table = document.getElementById('comparisonTable');
  if (!table || !window.BaseCore) return;

  const core = window.BaseCore;
  const tbody = table.querySelector('tbody');
  if (!tbody) return;

  const values = [];
  for (let i = 0; i <= 15; i++) values.push(BigInt(i));
  values.push(25n);

  const fragment = document.createDocumentFragment();
  values.forEach(function (value) {
    const row = document.createElement('tr');
    if (value === 25n) row.className = 'is-key';

    [10, 2, 8, 16].forEach(function (base) {
      const cell = document.createElement('td');
      cell.textContent = core.toBase(value, base);
      row.appendChild(cell);
    });

    fragment.appendChild(row);
  });

  tbody.replaceChildren(fragment);
})();
