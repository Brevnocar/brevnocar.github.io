/* Итоговый тест: прогресс, проверка ответов, разбор и результат. */
(function () {
  'use strict';

  const UI = window.SiteUI;
  const form = document.getElementById('quizForm');
  const questions = Array.from(document.querySelectorAll('.question-card'));
  const errorBox = document.getElementById('quizError');
  const submitBtn = document.getElementById('submitQuiz');
  const resetTop = document.getElementById('resetQuizTop');
  const retryBtn = document.getElementById('retryBtn');
  const answeredCount = document.getElementById('answeredCount');
  const progressFill = document.getElementById('quizProgressFill');
  const quizHint = document.getElementById('quizHint');
  const resultPanel = document.getElementById('quizResult');
  const scoreRing = document.getElementById('scoreRing');
  const scoreValue = document.getElementById('scoreValue');
  const resultTitle = document.getElementById('resultTitle');
  const resultText = document.getElementById('resultText');
  const resultPct = document.getElementById('resultPct');

  const total = questions.length;
  let submitted = false;

  function esc(value) { return UI ? UI.escapeHtml(value) : String(value); }

  function selectedInput(card) {
    return card.querySelector('input[type="radio"]:checked');
  }

  function updateProgress() {
    const answered = questions.filter(function (q) { return Boolean(selectedInput(q)); }).length;
    answeredCount.textContent = answered + ' из ' + total;
    progressFill.style.width = ((answered / total) * 100).toFixed(1) + '%';
    quizHint.textContent = submitted
      ? 'Результат: ' + scoreValue.textContent + ' из ' + total
      : 'Отвечено ' + answered + ' из ' + total;
  }

  function hideError() {
    errorBox.hidden = true;
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function grade() {
    let score = 0;
    questions.forEach(function (card) {
      const correct = Number(card.dataset.correct);
      const inputs = Array.from(card.querySelectorAll('input[type="radio"]'));
      const selected = selectedInput(card);
      const selectedIndex = selected ? Number(selected.value) : -1;
      const options = Array.from(card.querySelectorAll('.option'));
      const isCorrect = selectedIndex === correct;
      if (isCorrect) score++;

      options.forEach(function (option, index) {
        option.classList.add('disabled');
        if (index === correct) option.classList.add('is-correct');
        if (index === selectedIndex && !isCorrect) option.classList.add('is-wrong');
      });

      const explanation = card.querySelector('.q-explanation');
      if (explanation) {
        if (!explanation.dataset.original) explanation.dataset.original = explanation.innerHTML;
        const correctText = options[correct].querySelector('.option-text').textContent;
        explanation.innerHTML = '<span class="' + (isCorrect ? 'res-ok' : 'res-bad') + '">' +
          (isCorrect ? 'Верно.' : 'Неверно.') + '</span> Правильный ответ: <strong>' +
          esc(correctText) + '</strong>. ' + explanation.dataset.original;
        explanation.hidden = false;
      }
      inputs.forEach(function (input) { input.disabled = true; });
    });

    const percent = Math.round((score / total) * 100);
    scoreValue.textContent = String(score);
    scoreRing.style.setProperty('--p', percent);
    resultPct.textContent = score + ' из ' + total + ' · ' + percent + '%';
    answeredCount.textContent = total + ' из ' + total;
    progressFill.style.width = '100%';

    let title = '';
    let text = '';
    if (score === total) {
      title = 'Идеальный результат!';
      text = 'Все десять ответов верны. Вы уверенно разбираетесь в системах счисления, переводе чисел и таблицах истинности. Отличная работа!';
    } else if (score >= 8) {
      title = 'Очень хороший результат';
      text = 'Основные правила усвоены. Осталось закрепить пару деталей — посмотрите разбор ошибок ниже и загляните в соответствующие разделы теории.';
    } else if (score >= 6) {
      title = 'Неплохо, но есть что повторить';
      text = 'База уже есть, но некоторые шаги пока путаются. Обратите внимание на таблицу деления и двоичную арифметику, затем пройдите тест ещё раз.';
    } else {
      title = 'Стоит вернуться к теории';
      text = 'Не расстраивайтесь: разбор ответов ниже объясняет каждый шаг. Вернитесь к разделам «Общие сведения» и «Двоичная система», затем попробуйте тест ещё раз.';
    }
    resultTitle.textContent = title;
    resultText.textContent = text;

    submitted = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Ответы проверены';
    quizHint.textContent = 'Результат: ' + score + ' из ' + total;
    resultPanel.hidden = false;
    hideError();

    requestAnimationFrame(function () {
      resultPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (submitted) return;

    const unanswered = questions.filter(function (card) { return !selectedInput(card); });
    if (unanswered.length) {
      questions.forEach(function (card) {
        card.classList.toggle('invalid', !selectedInput(card));
      });
      showError('Ответьте на все вопросы: осталось ' + unanswered.length +
        '. Проверка станет доступна, когда будут отмечены все ' + total + ' ответов.');
      unanswered[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    questions.forEach(function (card) { card.classList.remove('invalid'); });
    hideError();
    grade();
  });

  form.addEventListener('change', function (e) {
    const card = e.target.closest('.question-card');
    if (card) card.classList.remove('invalid');
    if (questions.every(function (q) { return Boolean(selectedInput(q)); })) hideError();
    updateProgress();
  });

  function resetQuiz() {
    form.reset();
    submitted = false;
    questions.forEach(function (card) {
      card.classList.remove('invalid');
      card.querySelectorAll('input[type="radio"]').forEach(function (input) { input.disabled = false; });
      card.querySelectorAll('.option').forEach(function (option) {
        option.classList.remove('is-correct', 'is-wrong', 'disabled');
      });
      const explanation = card.querySelector('.q-explanation');
      if (explanation) {
        if (explanation.dataset.original) explanation.innerHTML = explanation.dataset.original;
        explanation.hidden = true;
      }
    });
    resultPanel.hidden = true;
    scoreRing.style.setProperty('--p', 0);
    scoreValue.textContent = '0';
    resultPct.textContent = '';
    submitBtn.disabled = false;
    submitBtn.textContent = 'Проверить ответы';
    hideError();
    updateProgress();
    document.querySelector('.quiz-intro').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  resetTop.addEventListener('click', resetQuiz);
  retryBtn.addEventListener('click', resetQuiz);

  updateProgress();
})();
