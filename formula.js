const Formula = (() => {
  "use strict";

  const FUNCTIONS = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    exp: Math.exp,
    log: Math.log,
    ln: Math.log,
    sqrt: Math.sqrt,
    abs: Math.abs,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    pow: Math.pow,
    min: Math.min,
    max: Math.max
  };

  function tokenize(input) {
    const tokens = [];
    let index = 0;

    while (index < input.length) {
      const char = input[index];

      if (/\s/.test(char)) {
        index++;
        continue;
      }

      if (/[0-9.]/.test(char)) {
        let end = index;
        let dots = 0;
        while (end < input.length && /[0-9.]/.test(input[end])) {
          if (input[end] === ".") dots++;
          end++;
        }
        if (dots > 1) throw new Error("Nombre invalide");
        const raw = input.slice(index, end);
        const value = Number(raw);
        if (!Number.isFinite(value)) throw new Error(`Nombre invalide : ${raw}`);
        tokens.push({ type: "number", value });
        index = end;
        continue;
      }

      if (/[A-Za-z_]/.test(char)) {
        let end = index + 1;
        while (end < input.length && /[A-Za-z_0-9]/.test(input[end])) end++;
        tokens.push({ type: "identifier", value: input.slice(index, end) });
        index = end;
        continue;
      }

      if ("+-*/^(),".includes(char)) {
        tokens.push({ type: char });
        index++;
        continue;
      }

      throw new Error(`Caractère inattendu : ${char}`);
    }

    tokens.push({ type: "eof" });
    return tokens;
  }

  function parse(input) {
    if (typeof input !== "string" || !input.trim()) throw new Error("Formule vide");
    const tokens = tokenize(input);
    let position = 0;

    function peek() {
      return tokens[position];
    }

    function consume(type) {
      if (peek().type !== type) throw new Error(`Attendu : ${type}`);
      return tokens[position++];
    }

    function parseExpression() {
      let node = parseTerm();
      while (peek().type === "+" || peek().type === "-") {
        const op = peek().type;
        position++;
        node = { type: "binary", op, left: node, right: parseTerm() };
      }
      return node;
    }

    function parseTerm() {
      let node = parseUnary();
      while (peek().type === "*" || peek().type === "/") {
        const op = peek().type;
        position++;
        node = { type: "binary", op, left: node, right: parseUnary() };
      }
      return node;
    }

    function parseUnary() {
      if (peek().type === "+" || peek().type === "-") {
        const op = peek().type;
        position++;
        return { type: "unary", op, argument: parseUnary() };
      }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      if (peek().type === "^") {
        position++;
        return { type: "binary", op: "^", left: base, right: parseUnary() };
      }
      return base;
    }

    function parsePrimary() {
      const token = peek();

      if (token.type === "number") {
        position++;
        return { type: "number", value: token.value };
      }

      if (token.type === "identifier") {
        position++;
        if (peek().type === "(") {
          position++;
          const args = [];
          if (peek().type !== ")") {
            args.push(parseExpression());
            while (peek().type === ",") {
              position++;
              args.push(parseExpression());
            }
          }
          consume(")");
          return { type: "call", name: token.value, args };
        }
        return { type: "variable", name: token.value };
      }

      if (token.type === "(") {
        position++;
        const node = parseExpression();
        consume(")");
        return node;
      }

      throw new Error(`Token inattendu : ${token.type}`);
    }

    const ast = parseExpression();
    consume("eof");
    return ast;
  }

  function evaluate(node, scope) {
    if (node.type === "number") return node.value;

    if (node.type === "variable") {
      if (node.name === "pi") return Math.PI;
      if (node.name === "e") return Math.E;
      if (Object.prototype.hasOwnProperty.call(scope, node.name)) return scope[node.name];
      throw new Error(`Variable inconnue : ${node.name}`);
    }

    if (node.type === "unary") {
      const value = evaluate(node.argument, scope);
      return node.op === "-" ? -value : +value;
    }

    if (node.type === "binary") {
      const left = evaluate(node.left, scope);
      const right = evaluate(node.right, scope);
      if (node.op === "+") return left + right;
      if (node.op === "-") return left - right;
      if (node.op === "*") return left * right;
      if (node.op === "/") return left / right;
      if (node.op === "^") return Math.pow(left, right);
      throw new Error(`Opérateur inconnu : ${node.op}`);
    }

    if (node.type === "call") {
      const fn = FUNCTIONS[node.name];
      if (!fn) throw new Error(`Fonction inconnue : ${node.name}`);
      const args = node.args.map(arg => evaluate(arg, scope));
      return fn(...args);
    }

    throw new Error("Nœud invalide");
  }

  function compile(input) {
    const ast = parse(input);
    return scope => evaluate(ast, scope || {});
  }

  function validate(input) {
    const fn = compile(input);
    fn({ t: 0 });
    return true;
  }

  return { compile, validate };
})();

if (typeof globalThis !== "undefined") globalThis.Formula = Formula;
if (typeof module !== "undefined" && module.exports) module.exports = Formula;
