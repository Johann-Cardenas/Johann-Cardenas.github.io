/* Minimal test harness: no dependencies, one line per failure, a count at
   the end, non-zero exit when anything failed. */

export const results = { pass: 0, fail: 0, failures: [], group: '' };

export function group(name) {
    results.group = name;
    process.stdout.write(`\n— ${name}\n`);
}

export function check(name, ok, detail = '') {
    if (ok) { results.pass++; return true; }
    results.fail++;
    const line = `${results.group} :: ${name}${detail ? ` — ${detail}` : ''}`;
    results.failures.push(line);
    process.stdout.write(`  FAIL ${line}\n`);
    return false;
}

export const near = (a, b, tol) => Math.abs(a - b) <= tol;

export function checkNear(name, actual, expected, tol) {
    return check(name, Number.isFinite(actual) && near(actual, expected, tol), `got ${actual}, expected ${expected} ± ${tol}`);
}

export function throwsCheck(name, fn) {
    try { fn(); } catch { return check(name, true); }
    return check(name, false, 'did not throw');
}

export function summary() {
    process.stdout.write(`\n${results.pass} passed, ${results.fail} failed\n`);
    if (results.fail) {
        process.stdout.write('\nFailures:\n' + results.failures.map((f) => '  ' + f).join('\n') + '\n');
        process.exitCode = 1;
    }
}
