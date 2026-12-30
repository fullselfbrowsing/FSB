'use strict';

/**
 * The service worker's scripts, parsed in the order the browser loads them.
 *
 * background.js is a classic script that loads the others with importScripts,
 * all into one global scope. This helper answers two questions about them:
 *
 *   openWorker   which scripts the worker loads, what each declares at top
 *                level, and which global names each of its statements uses;
 *   earlyUses    which names are used while the worker is still loading, at a
 *                point where the script that declares them has not loaded yet.
 *
 * The second matters for the files in extension/background/. A function written
 * in background.js exists from the file's first line. In a file of its own it
 * exists only once that file has loaded, and code that asks for it earlier does
 * not fail: `typeof fn === 'function'` is simply false, and another branch runs.
 *
 * tests/worker-dead-code.test.js and tests/worker-parts.test.js use it.
 */

const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const ENTRY = 'background.js';
const GLOBAL_OBJECTS = new Set(['globalThis', 'self', 'window', 'global', 'root']);
// These keep their callback for later, always after the running script has ended.
const LATER = new Set(['then', 'catch', 'finally', 'addListener', 'addEventListener',
  'setTimeout', 'setInterval', 'queueMicrotask']);
// So does every extension API: chrome.x.y(..., callback) answers in a later task.
const isChromeApi = (node) => {
  let at = node;
  while (at && at.type === 'MemberExpression') at = at.object;
  return Boolean(at) && node !== at && at.type === 'Identifier' && !at.$ref && at.name === 'chrome';
};
// ws.send() is the browser's, whatever functions called send a file has itself.
const isSocketSend = ({ object, property }) => property.name === 'send'
  && /^_?(ws|socket)$/i.test(object.type === 'MemberExpression' && !object.computed ? object.property.name : object.name || '');
const isFunction = (node) => Boolean(node) && /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type);
const isClass = (node) => Boolean(node) && /^Class(Declaration|Expression)$/.test(node.type);

function children(node) {
  const found = [];
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key.startsWith('$')) continue;
    const value = node[key];
    if (Array.isArray(value)) found.push(...value.filter((item) => item && typeof item.type === 'string'));
    else if (value && typeof value.type === 'string') found.push(value);
  }
  return found;
}

function walk(node, visit) {
  visit(node);
  for (const child of children(node)) walk(child, visit);
}

// ---------------------------------------------------------------------------
// Scopes: every identifier that is a reference gets node.$ref, its local
// binding or null for a global one.
// ---------------------------------------------------------------------------

function patternNames(pattern, into) {
  if (!pattern) return into;
  if (pattern.type === 'Identifier') into.push(pattern.name);
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => patternNames(p.value || p.argument, into));
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((p) => patternNames(p, into));
  else if (pattern.type === 'AssignmentPattern') patternNames(pattern.left, into);
  else if (pattern.type === 'RestElement') patternNames(pattern.argument, into);
  return into;
}

// The names a statement declares, each with the function or class it holds.
function declarations(node) {
  if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') return [[node.id.name, node]];
  if (node.type !== 'VariableDeclaration') return [];
  return node.declarations.flatMap((d) => patternNames(d.id, []).map((name) => [
    name, d.id.type === 'Identifier' && (isFunction(d.init) || isClass(d.init)) ? d.init : null,
  ]));
}

// `var` reaches the enclosing function from any depth.
function hoistedVars(node, scope) {
  for (const child of children(node)) {
    if (isFunction(child) || isClass(child)) continue;
    if (child.type === 'VariableDeclaration' && child.kind === 'var') declare(scope, child);
    hoistedVars(child, scope);
  }
}

function declare(scope, statement) {
  for (const [name, holds] of declarations(statement)) {
    if (!scope.names.has(name) || holds) scope.names.set(name, { holds });
  }
}

function resolveScopes(ast) {
  const lookup = (scope, name) => {
    for (let at = scope; at; at = at.parent) if (at.names.has(name)) return at.names.get(name);
    return null;
  };
  const open = (parent) => ({ parent, names: new Map() });
  const lexical = (scope, statements) => statements.forEach((s) => {
    if (s.type !== 'VariableDeclaration' || s.kind !== 'var') declare(scope, s);
  });
  function visit(node, scope) {
    if (!node) return;
    if (isFunction(node)) {
      const own = open(scope);
      if (node.type === 'FunctionExpression' && node.id) own.names.set(node.id.name, { holds: node });
      if (node.type !== 'ArrowFunctionExpression') own.names.set('arguments', { holds: null });
      node.params.forEach((p) => patternNames(p, []).forEach((name) => own.names.set(name, { holds: null })));
      if (node.body.type === 'BlockStatement') {
        hoistedVars(node.body, own);
        lexical(own, node.body.body);
        node.params.forEach((p) => visit(p, own));
        node.body.body.forEach((s) => visit(s, own));
      } else {
        node.params.forEach((p) => visit(p, own));
        visit(node.body, own);
      }
      return;
    }
    switch (node.type) {
      case 'Identifier':
        node.$ref = lookup(scope, node.name);
        node.$isRef = true;
        return;
      case 'ClassExpression':
      case 'ClassDeclaration': {
        const own = open(scope);
        if (node.type === 'ClassExpression' && node.id) own.names.set(node.id.name, { holds: node });
        visit(node.superClass, own);
        node.body.body.forEach((member) => visit(member, own));
        return;
      }
      case 'BlockStatement':
      case 'StaticBlock': {
        const own = open(scope);
        lexical(own, node.body);
        node.body.forEach((s) => visit(s, own));
        return;
      }
      case 'SwitchStatement': {
        visit(node.discriminant, scope);
        const own = open(scope);
        node.cases.forEach((c) => lexical(own, c.consequent));
        node.cases.forEach((c) => { visit(c.test, own); c.consequent.forEach((s) => visit(s, own)); });
        return;
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const own = open(scope);
        const head = node.init || node.left;
        if (head && head.type === 'VariableDeclaration' && head.kind !== 'var') declare(own, head);
        children(node).forEach((child) => visit(child, own));
        return;
      }
      case 'CatchClause': {
        const own = open(scope);
        patternNames(node.param, []).forEach((name) => own.names.set(name, { holds: null }));
        visit(node.param, own);
        visit(node.body, own);
        return;
      }
      case 'MemberExpression':
        visit(node.object, scope);
        if (node.computed) visit(node.property, scope);
        return;
      case 'Property':
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (node.computed) visit(node.key, scope);
        visit(node.value, scope);
        return;
      case 'LabeledStatement':
        visit(node.body, scope);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      default:
        children(node).forEach((child) => visit(child, scope));
    }
  }
  // The script's own top level is the shared global scope: its names stay unresolved here.
  ast.body.forEach((statement) => visit(statement, null));
}

// ---------------------------------------------------------------------------
// The worker
// ---------------------------------------------------------------------------

const isGlobalObject = (node) => node.type === 'Identifier' && !node.$ref && GLOBAL_OBJECTS.has(node.name);

function importedFiles(call) {
  return call.arguments.map((argument) => {
    if (argument.type !== 'Literal' || typeof argument.value !== 'string') throw new Error('importScripts is called with something other than a file name');
    return argument.value.replace(/^\//, '');
  });
}

const isImport = (node) => node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'importScripts';

function parseScript(file, source) {
  let ast;
  try {
    ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  } catch (error) {
    throw new Error(`${file} does not parse: ${error.message}`);
  }
  resolveScopes(ast);
  const names = new Map();
  for (const statement of ast.body) for (const [name, holds] of declarations(statement)) names.set(name, { statement, holds });
  hoistedTopVars(ast, names);
  return { file, source, ast, names };
}

// A `var` inside a top-level block or `if` is a global as well.
function hoistedTopVars(ast, names) {
  const scope = { names: new Map() };
  hoistedVars(ast, scope);
  for (const name of scope.names.keys()) if (!names.has(name)) names.set(name, { statement: null, holds: null });
}

/**
 * Reads background.js and everything it loads.
 *   read(file)   the source of a script, by its path under extension/;
 *   preamble     text the Safari build puts ahead of background.js.
 */
function openWorker({ root = path.join(__dirname, '..', '..'), read, preamble = '' } = {}) {
  const readFile = read || ((file) => fs.readFileSync(path.join(root, 'extension', file), 'utf8'));
  const scripts = new Map();
  const open = (file) => {
    if (scripts.has(file)) return;
    const script = parseScript(file, (file === ENTRY ? preamble : '') + readFile(file));
    scripts.set(file, script);
    walk(script.ast, (node) => { if (isImport(node)) importedFiles(node).forEach(open); });
  };
  open(ENTRY);
  // Lines are reported as they are in the file on disk.
  const offset = preamble.split('\n').length - 1;
  const lineOf = (file, node) => node.loc.start.line - (file === ENTRY ? offset : 0);
  return { scripts, lineOf, parts: [...scripts.keys()].filter((file) => file.startsWith('background/')) };
}

// Global names a piece of code can reach: bare, as globalThis.name, or spelled in a string.
function globalNames(node) {
  const found = new Set();
  walk(node, (n) => {
    if (n.type === 'Identifier' && n.$isRef && !n.$ref) found.add(n.name);
    else if (n.type === 'MemberExpression' && !n.computed) found.add(n.property.name);
    else if (n.type === 'Literal' && typeof n.value === 'string') found.add(n.value);
  });
  return found;
}

// ---------------------------------------------------------------------------
// What nothing reaches
// ---------------------------------------------------------------------------

const runsCode = (declaration) => declaration.declarations.some((d) => {
  let runs = false;
  if (d.init && !isFunction(d.init)) walk(d.init, (n) => { if (n.type === 'CallExpression' || n.type === 'AwaitExpression') runs = true; });
  return runs;
});

// `globalThis.name = value;` as a statement of its own only offers the name to others.
function offeredName(statement) {
  const expression = statement.type === 'ExpressionStatement' ? statement.expression : null;
  if (!expression || expression.type !== 'AssignmentExpression' || expression.left.type !== 'MemberExpression') return null;
  return !expression.left.computed && isGlobalObject(expression.left.object) ? expression.left.property.name : null;
}

/**
 * The top-level names of background.js and its parts that no running code
 * reaches: not from a statement that runs, not from another worker script, not
 * even as a string. `keep` lists names to count as reached.
 */
function unreachable(worker, { keep = [] } = {}) {
  const own = [ENTRY, ...worker.parts];
  const pieces = own.flatMap((file) => worker.scripts.get(file).ast.body.map((statement) => {
    const offered = offeredName(statement);
    const names = offered ? [offered] : declarations(statement).map(([name]) => name);
    const idle = offered ? !/Call|New/.test(statement.expression.right.type)
      : /^(Function|Class|Variable)Declaration$/.test(statement.type);
    const uses = globalNames(offered ? statement.expression.right : statement);
    return { file, statement, names, idle, uses };
  }));
  const reached = new Set(keep);
  const queue = [];
  const reach = (name) => { if (!reached.has(name)) { reached.add(name); queue.push(name); } };
  for (const [file, script] of worker.scripts) if (!own.includes(file)) globalNames(script.ast).forEach(reach);
  const holders = new Map();
  for (const piece of pieces) for (const name of piece.names) holders.set(name, [...(holders.get(name) || []), piece]);
  const spread = (piece) => { if (!piece.done) { piece.done = true; piece.uses.forEach((name) => reach(name)); } };
  for (const piece of pieces) {
    // A declaration whose value comes from a call runs that call, wanted or not.
    if (!piece.idle || (piece.statement.type === 'VariableDeclaration' && runsCode(piece.statement))) {
      piece.uses.forEach((name) => { if (!piece.names.includes(name)) reach(name); });
    }
  }
  keep.forEach((name) => (holders.get(name) || []).forEach(spread));
  while (queue.length) (holders.get(queue.pop()) || []).forEach(spread);
  return pieces.filter((piece) => piece.idle).flatMap((piece) => piece.names
    .filter((name) => !reached.has(name))
    .map((name) => ({ name, file: piece.file, line: worker.lineOf(piece.file, piece.statement), lines: piece.statement.loc.end.line - piece.statement.loc.start.line + 1 })));
}

// ---------------------------------------------------------------------------
// What runs while the worker loads
// ---------------------------------------------------------------------------

/**
 * Plays the worker's start in order and returns every use of a watched name
 * before the script that declares it has loaded.
 *   watch    the files whose declarations are watched (default: the parts).
 *
 * Every branch counts as taken, and every function handed to a call as called,
 * unless the call keeps it for later. A method call Name.method() is followed
 * into every function of that name in the scripts that set Name; on any other
 * value, into those of its own file. A call that no text shows, such as
 * table[key](), is out of reach here: the trap in tests/worker-boot.test.mjs
 * watches the same names in a running worker.
 */
function earlyUses(worker, { watch = worker.parts } = {}) {
  const { scripts, lineOf } = worker;
  const declaredIn = new Map();
  for (const file of watch) for (const name of scripts.get(file).names.keys()) declaredIn.set(name, file);

  const byName = new Map();
  const add = (index, name, fn) => { if (!index.has(name)) index.set(name, new Set()); index.get(name).add(fn); };
  const fileOf = new Map();
  const heldBy = (node) => {
    if (isFunction(node) || isClass(node)) return [node];
    if (!node || node.type !== 'Identifier') return [];
    if (node.$ref) return node.$ref.holds ? [node.$ref.holds] : [];
    return [...(byName.get(node.name) || [])];
  };
  for (const script of scripts.values()) {
    for (const [name, { holds }] of script.names) if (holds) add(byName, name, holds);
  }
  const methodsOf = new Map();
  const setBy = new Map();
  for (const [name, script] of scripts) {
    const methods = new Map();
    methodsOf.set(name, methods);
    for (const declared of script.names.keys()) add(setBy, declared, name);
    walk(script.ast, (node) => {
      if (isFunction(node) || isClass(node)) fileOf.set(node, name);
      if ((node.type === 'Property' || node.type === 'MethodDefinition' || node.type === 'PropertyDefinition') && !node.computed) {
        heldBy(node.value).forEach((fn) => add(methods, String(node.key.name || node.key.value), fn));
      } else if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && !node.left.computed) {
        add(setBy, node.left.property.name, name);
        heldBy(node.right).forEach((fn) => add(methods, node.left.property.name, fn));
      }
    });
  }
  // The functions x.method() may mean.
  const methodTargets = (object, method) => {
    const name = object.type === 'Identifier' && !object.$ref ? object.name
      : object.type === 'MemberExpression' && !object.computed && isGlobalObject(object.object) ? object.property.name : null;
    const files = name === null ? [file] : [...(setBy.get(name) || [])];
    return files.flatMap((from) => [...(methodsOf.get(from).get(method) || [])]);
  };

  const loaded = new Set();
  const entered = new Set();
  const found = [];
  const seen = new Set();
  const trail = [];
  let file = ENTRY;

  const use = (name, node) => {
    const part = declaredIn.get(name);
    if (!part || loaded.has(part)) return;
    const at = `${file}:${lineOf(file, node)}`;
    if (seen.has(name + at)) return;
    seen.add(name + at);
    found.push({ name, part, at, through: trail.join(' > ') });
  };

  function runScript(name) {
    if (loaded.has(name)) return;
    loaded.add(name);
    const before = file;
    file = name;
    run(scripts.get(name).ast);
    file = before;
  }

  // The first call is the earliest, and later calls find more scripts loaded, so once is enough.
  function call(fn) {
    if (entered.has(fn)) return;
    entered.add(fn);
    const before = file;
    file = fileOf.get(fn);
    trail.push((fn.id && fn.id.name) || `${file}:${lineOf(file, fn)}`);
    if (isClass(fn)) {
      heldBy(fn.superClass).forEach(call);
      for (const member of fn.body.body) {
        if (member.type === 'MethodDefinition' && member.kind === 'constructor') call(member.value);
        if (member.type === 'PropertyDefinition' && !member.static) run(member.value);
      }
    } else {
      fn.params.forEach(run);
      run(fn.body);
    }
    trail.pop();
    file = before;
  }

  // The result says whether control surely stops here (await, return, throw, or a
  // jump), so that what follows cannot run before the worker has loaded.
  function runAll(nodes) {
    for (const node of nodes) if (run(node)) return true;
    return false;
  }

  function runCall(node) {
    const { callee } = node;
    if (isImport(node)) {
      importedFiles(node).forEach(runScript);
      return false;
    }
    if (!isFunction(callee) && run(callee)) return true;
    if (runAll(node.arguments.filter((argument) => !isFunction(argument)))) return true;
    const method = callee.type === 'MemberExpression' && !callee.computed ? callee.property.name : null;
    const target = method || callee.name;
    heldBy(callee).forEach(call);
    if (method && isGlobalObject(callee.object)) (byName.get(method) || []).forEach(call);
    if (method && (method === 'call' || method === 'apply')) heldBy(callee.object).forEach(call);
    if (method && !isSocketSend(callee)) methodTargets(callee.object, method).forEach(call);
    if (!LATER.has(target) && !isChromeApi(callee)) node.arguments.forEach((argument) => heldBy(argument).filter(isFunction).forEach(call));
    return false;
  }

  function run(node) {
    if (!node) return false;
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        return false;
      case 'ClassDeclaration':
      case 'ClassExpression':
        run(node.superClass);
        for (const member of node.body.body) {
          if (member.computed) run(member.key);
          if (member.type === 'StaticBlock' || (member.type === 'PropertyDefinition' && member.static)) run(member.type === 'StaticBlock' ? { type: 'BlockStatement', body: member.body } : member.value);
        }
        return false;
      case 'Identifier':
        if (node.$isRef && !node.$ref) use(node.name, node);
        return false;
      case 'Literal':
        if (typeof node.value === 'string') use(node.value, node);
        return false;
      case 'MemberExpression':
        if (run(node.object)) return true;
        if (node.computed) return run(node.property);
        use(node.property.name, node.property);
        return false;
      case 'Property':
        if (node.computed) run(node.key);
        return run(node.value);
      case 'CallExpression':
      case 'NewExpression':
        return runCall(node);
      case 'AwaitExpression':
        run(node.argument);
        return true;
      case 'ReturnStatement':
      case 'ThrowStatement':
        run(node.argument);
        return true;
      case 'BreakStatement':
      case 'ContinueStatement':
        return true;
      case 'BlockStatement':
      case 'Program':
        return runAll(node.body);
      case 'IfStatement':
      case 'ConditionalExpression': {
        if (run(node.test)) return true;
        const yes = run(node.consequent);
        const no = run(node.alternate);
        return yes && no;
      }
      case 'LogicalExpression':
        if (run(node.left)) return true;
        run(node.right);
        return false;
      case 'AssignmentExpression':
        run(node.left);
        return run(node.right) && !/^(\|\||&&|\?\?)=$/.test(node.operator);
      case 'ForStatement':
        if (run(node.init) || run(node.test)) return true;
        run(node.body);
        run(node.update);
        return false;
      case 'ForInStatement':
      case 'ForOfStatement':
        if (run(node.right) || node.await) return true;
        run(node.left);
        run(node.body);
        return false;
      case 'WhileStatement':
        if (run(node.test)) return true;
        run(node.body);
        return false;
      case 'DoWhileStatement':
        run(node.body);
        run(node.test);
        return false;
      case 'SwitchStatement':
        if (run(node.discriminant)) return true;
        node.cases.forEach((c) => { run(c.test); runAll(c.consequent); });
        return false;
      case 'TryStatement': {
        const stopped = run(node.block);
        const handled = node.handler ? run(node.handler.body) : stopped;
        return run(node.finalizer) || (stopped && handled);
      }
      case 'LabeledStatement':
      case 'ChainExpression':
        run(node.body || node.expression);
        return false;
      default:
        return runAll(children(node));
    }
  }

  runScript(ENTRY);
  const never = [...scripts.keys()].filter((name) => !loaded.has(name));
  return { found, never, entered: entered.size };
}

module.exports = { ENTRY, openWorker, parseScript, unreachable, earlyUses, globalNames, declarations, walk, isImport, importedFiles };
