// Small calculator for the address bar: + - * / ^ % parentheses, √/sqrt, π. No eval.

function tokenize(src) {
  const s = src
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π|\bpi\b/gi, String(Math.PI))
    .replace(/√|\bsqrt\b|\bkök\b/gi, 'r')
    .replace(/\s+/g, '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.,]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.,]/.test(s[j])) j++;
      let num = s.slice(i, j);
      // "3,5" is a decimal comma; "1.000.000" or "1,000" thousands are not supported on purpose.
      if (num.includes(',') && !num.includes('.')) num = num.replace(',', '.');
      if (!/^\d*\.?\d+$|^\d+\.$/.test(num)) return null;
      out.push({ t: 'n', v: parseFloat(num) });
      i = j;
    } else if ('+-*/^%()r'.includes(c)) {
      out.push({ t: c });
      i++;
    } else {
      return null;
    }
  }
  return out;
}

// Recursive descent: expr = term (+|- term)*, term = power (*|/|% power)*, power = unary (^ power)?
function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos] && tokens[pos].t;
  function primary() {
    const tk = tokens[pos];
    if (!tk) throw new Error('end');
    if (tk.t === 'n') {
      pos++;
      return tk.v;
    }
    if (tk.t === '(') {
      pos++;
      const v = expr();
      if (peek() !== ')') throw new Error('paren');
      pos++;
      return v;
    }
    if (tk.t === 'r') {
      pos++;
      return Math.sqrt(unary());
    }
    throw new Error('token');
  }
  function unary() {
    if (peek() === '-') {
      pos++;
      return -unary();
    }
    if (peek() === '+') {
      pos++;
      return unary();
    }
    return primary();
  }
  function power() {
    const base = unary();
    if (peek() === '^') {
      pos++;
      return Math.pow(base, power());
    }
    return base;
  }
  function term() {
    let v = power();
    for (;;) {
      const op = peek();
      if (op === '*') {
        pos++;
        v *= power();
      } else if (op === '/') {
        pos++;
        v /= power();
      } else if (op === '%') {
        pos++;
        // "200 % " at the end means percent of nothing; "50%20" is modulo.
        if (pos >= tokens.length || peek() === ')' || peek() === '+' || peek() === '-') v /= 100;
        else v %= power();
      } else return v;
    }
  }
  function expr() {
    let v = term();
    for (;;) {
      const op = peek();
      if (op === '+') {
        pos++;
        v += term();
      } else if (op === '-') {
        pos++;
        v -= term();
      } else return v;
    }
  }
  const v = expr();
  if (pos !== tokens.length) throw new Error('trailing');
  return v;
}

// Returns a formatted answer, or null when the text isn't a calculation.
function calculate(text) {
  const src = (text || '').trim().replace(/=$/, '');
  if (!src || src.length > 120) return null;
  if (!/[+\-*/^%×÷√]|sqrt|kök/i.test(src.replace(/^[-+]/, ''))) return null;
  if (!/\d/.test(src)) return null;
  const tokens = tokenize(src);
  if (!tokens || !tokens.length) return null;
  let v;
  try {
    v = parse(tokens);
  } catch {
    return null;
  }
  if (!Number.isFinite(v)) return null;
  const rounded = Math.round(v * 1e10) / 1e10;
  return rounded.toLocaleString('tr-TR', { maximumFractionDigits: 10 });
}

module.exports = { calculate };
