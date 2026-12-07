export function validRubric(questions) {
  return Array.isArray(questions) && questions.length <= 500 &&
    questions.every(q => q && typeof q.id === "string" && q.id.length > 0 &&
      q.id.length <= 80 && typeof q.name === "string" && q.name.trim() &&
      q.name.length <= 80 && Number.isInteger(q.page) && q.page >= 0 && q.page < 10000 &&
      Number.isFinite(q.max) && q.max >= 0.01 && q.max <= 10000 &&
      Number(q.max.toFixed(2)) === q.max) &&
    new Set(questions.map(q => q.id)).size === questions.length;
}

export function scoreValue(text, question) {
  const parts = /^(\d+(?:\.\d{1,2})?|\.\d{1,2})(?:\s*\/\s*(\d+(?:\.\d{1,2})?))?$/.exec(text.trim());
  if (!parts || Number(parts[1]) > question.max || (parts[2] && Number(parts[2]) !== question.max))
    throw new Error(`Enter a score from 0 to ${question.max} for ${question.name}.`);
  return Number(parts[1]);
}

export function pageGrades(page, questions) {
  const scores = new Map(page.marks.filter(mark => mark.rubricId).map(mark => [mark.rubricId, mark]));
  return questions.filter(question => question.page === page.index).map(question => {
    const mark = scores.get(question.id);
    return { question, mark, earned: mark ? scoreValue(mark.text, question) : null };
  });
}

export function examTotals(pages, questions) {
  let earned = 0, possible = 0, ungraded = 0;
  for (const page of pages) {
    for (const grade of pageGrades(page, questions)) {
      possible += grade.question.max;
      if (grade.earned === null) ungraded++;
      else earned += grade.earned;
    }
  }
  return { earned: +earned.toFixed(2), possible: +possible.toFixed(2), ungraded };
}
