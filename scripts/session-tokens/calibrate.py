"""Fit the shipped task-token estimator. Python 3.14, standard library, offline."""
import argparse
import collections
from compression import zstd
import datetime
import hashlib
import json
import math
from pathlib import Path
import re
import statistics
import sqlite3

FEATURES = ['read', 'script', 'action', 'request_bytes', 'result_bytes', 'active_seconds']
NAME = re.compile(r'^(?:mcp__)?(?:fsb|plugin_fsb_fsb|user-fsb)__(\w+)$')
WRAPPED = re.compile(r'\bawait\s+tools\.mcp__fsb__(\w+)\s*\(')


def family(name):
    if name.startswith(('read_', 'get_', 'list_', 'search_', 'capture_', 'inspect_', 'find_')):
        return 0
    return 1 if name in ('execute_js', 'execute_script') else 2


def size(value):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            pass
    if isinstance(value, list) and len(value) == 1 and isinstance(value[0], dict) and value[0].get('type') == 'text':
        return size(value[0].get('text', ''))
    return len(json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf8', 'replace'))


def timestamp(value):
    return datetime.datetime.fromisoformat(value).timestamp() if value else 0


def task():
    return dict(calls={}, responses={}, complete=False, missing=False, other=False)


def call(t, key, name, args, at):
    if name and key:
        t['calls'].setdefault(key, [family(name), size(args), 0, at, at])
    else:
        t['other'] = True


def result(t, key, value, at):
    if key in t['calls']:
        t['calls'][key][2] = size(value)
        t['calls'][key][4] = at


def example(t, conversation, client):
    if not t or not t['complete'] or t['missing'] or not t['calls'] or not t['responses']:
        return []
    x = [0] * len(FEATURES)
    # Union of observed call intervals avoids counting parallel calls twice.
    end = 0
    for kind, req, res, start, stop in sorted(t['calls'].values(), key=lambda c: c[3]):
        x[kind] += 1
        x[3] += req
        x[4] += res
        x[5] += max(0, stop - max(end, start))
        end = max(end, stop)
    return [(conversation, client, x, t.get('turn_total') or sum(t['responses'].values()), not t['other'])]


def claude(path):
    with path.open('rb') as f:
        if not any(b'mcp__fsb__' in l or b'mcp__plugin_fsb_fsb__' in l or b'mcp__user-fsb__' in l for l in f):
            return
        f.seek(0)
        t = None
        for line in f:
            try:
                o = json.loads(line)
            except ValueError:
                continue
            if o.get('sessionId') != path.stem or o.get('isSidechain') or o.get('isMeta') or o.get('isCompactSummary') or o.get('isVisibleInTranscriptOnly'):
                continue
            m = o.get('message') or {}
            content = m.get('content', [])
            blocks = content if isinstance(content, list) else []
            at = timestamp(o.get('timestamp'))
            if o.get('type') == 'user':
                results = [b for b in blocks if b.get('type') == 'tool_result']
                if results and t:
                    for b in results:
                        result(t, b.get('tool_use_id'), b.get('content'), at)
                elif not results and (isinstance(content, str) and content.strip() or any(b.get('type') in ('text', 'image') for b in blocks)):
                    yield from example(t, path.stem, 'Claude')
                    t = task()
            if t is None or o.get('type') != 'assistant' or m.get('model') in ('synthetic', '<synthetic>'):
                continue
            u = m.get('usage') or {}
            total = sum(u.get(k, 0) or 0 for k in ('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'))
            if m.get('id') and total > 0:
                t['responses'][m['id']] = max(t['responses'].get(m['id'], 0), total)
            else:
                t['missing'] = True
            t['complete'] = m.get('stop_reason') == 'end_turn'
            for b in blocks:
                if b.get('type') in ('tool_use', 'server_tool_use', 'mcp_tool_use'):
                    name = NAME.fullmatch(b.get('name', ''))
                    call(t, b.get('id'), name and name[1], b.get('input'), at)
        yield from example(t, path.stem, 'Claude')


def codex(path):
    conv = path.name.split('.jsonl')[0][-36:]
    tasks = collections.defaultdict(task)
    turn = None
    with (zstd.open(path, 'rb') if path.suffix == '.zst' else path.open('rb')) as f:
        for line in f:
            if not any(k in line for k in (b'turn_context', b'task_started', b'task_complete', b'token_usage_record', b'_call" ', b'_call"', b'_call_output"')):
                continue
            try:
                o = json.loads(line)
            except ValueError:
                continue
            a = o.get('payload') or {}
            top, kind = o.get('type'), a.get('type', '')
            if top == 'turn_context' or (top == 'event_msg' and kind == 'task_started'):
                turn = a.get('turn_id')
            key = a.get('turn_id') or turn
            if not key:
                continue
            t = tasks[key]
            if top == 'event_msg' and kind == 'task_complete':
                t['complete'] = True
            if top == 'token_usage_record' and a.get('thread_id') in (None, conv):
                u = a.get('usage') or {}
                if a.get('response_id') and u.get('total_tokens', 0) > 0:
                    t['responses'][a['response_id']] = u['total_tokens']
                    total = (a.get('turn_token_usage') or {}).get('total_tokens')
                    if isinstance(total, int) and total > 0:
                        t['turn_total'] = max(t.get('turn_total', 0), total)
                else:
                    t['missing'] = True
            if top != 'response_item':
                continue
            at = timestamp(o.get('timestamp'))
            if kind.endswith('_call_output'):
                result(t, a.get('call_id'), a.get('output'), at)
            elif kind.endswith('_call'):
                name = a.get('name', '')
                direct = NAME.fullmatch(name) or NAME.fullmatch((a.get('namespace') or '') + '__' + name)
                args = a.get('arguments', a.get('input', ''))
                wrap = WRAPPED.search(args) if isinstance(args, str) and name in ('exec', 'functions.exec') and args.count('tools.') == 1 and not re.search(r'\b(for|while|eval|function)\b|=>', args) else None
                match = direct or wrap
                call(t, a.get('call_id'), match and match[1], args, at)
    for t in tasks.values():
        yield from example(t, conv, 'Codex')


def sparse_sources(home):
    # These clients do not expose a trainable request-to-final example with
    # timed tool calls in the observed formats. Count the evidence separately.
    grok = collections.Counter()
    for p in (home/'.grok/sessions').rglob('chat_history.jsonl'):
        usage = p.with_name('usage.json')
        if not usage.is_file():
            continue
        with p.open('rb') as f:
            if not any(b'fsb__' in line for line in f):
                continue
        turns = json.loads(usage.read_bytes()).get('turns', [])
        if any(t.get('totalTokens', 0) > 0 for t in turns):
            grok['metered_conversations_with_fsb'] += 1
    cursor = home/'Library/Application Support/Cursor/User/globalStorage/state.vscdb'
    found = set()
    metered = set()
    if cursor.is_file():
        conn = sqlite3.connect(cursor.as_uri()+'?mode=ro', uri=True)
        try:
            for key, blob in conn.execute("""SELECT key,value FROM cursorDiskKV
                WHERE key >= 'bubbleId:' AND key < 'bubbleId;'
                AND (instr(value,'mcp-fsb-')>0 OR instr(value,'mcp-user-fsb-')>0)"""):
                data = json.loads(blob)
                tool = data.get('toolFormerData') or {}
                if not re.fullmatch(r'mcp-(?:user-)?fsb-[\w-]+', tool.get('name') or ''):
                    continue
                thread = key.split(':')[1]
                found.add(thread)
                usage = data.get('tokenCount') or {}
                if isinstance(usage, dict) and any(isinstance(usage.get(k), int) and usage[k] > 0 for k in ('inputTokens','outputTokens','totalTokens')):
                    metered.add(thread)
        finally:
            conn.close()
    return dict(Grok=dict(grok), Cursor=dict(conversations_with_fsb=len(found), with_metered_calls=len(metered)))


def split(row):
    return int.from_bytes(hashlib.sha256(row[0].encode()).digest()[:4], 'big') % 10


def fit(rows):
    # Ridge regression on log scales, with standardized predictors.
    xs = [[math.log1p(v) for v in r[2]] for r in rows]
    means = list(map(statistics.mean, zip(*xs)))
    stds = [statistics.pstdev(col) or 1 for col in zip(*xs)]
    x = [[1] + [(v-m)/s for v,m,s in zip(row, means, stds)] for row in xs]
    y = [math.log(r[3]) for r in rows]
    n = len(x[0])
    # Small positive-definite normal system, solved by Gauss-Jordan elimination.
    a = [[sum(row[i]*row[j] for row in x) + (8 if i == j and i else 0) for j in range(n)]
         + [sum(row[i]*target for row,target in zip(x,y))] for i in range(n)]
    for i in range(n):
        a[i] = [v/a[i][i] for v in a[i]]
        for j in range(n):
            if i != j:
                a[j] = [v-a[j][i]*w for v,w in zip(a[j],a[i])]
    weights = [a[i+1][-1]/stds[i] for i in range(n-1)]
    intercept = a[0][-1] - sum(w*m for w,m in zip(weights,means))
    # Arithmetic mean target for aggregate telemetry, corrected on training data only.
    coeff = [intercept] + weights
    coeff[0] += math.log(sum(y[3] for y in rows)/sum(predict(coeff,r) for r in rows))
    return coeff


def predict(coeff, row):
    return round(math.exp(min(20.7, max(0, coeff[0]+sum(w*math.log1p(x) for w,x in zip(coeff[1:],row[2]))))))


def metrics(rows, pred, bounds):
    ps = [pred(r) for r in rows]
    ys = [r[3] for r in rows]
    return dict(tasks=len(rows), conversations=len({r[0] for r in rows}),
                mean_absolute_error=round(statistics.mean(abs(p-y) for p,y in zip(ps,ys))),
                aggregate_bias=(sum(ps)-sum(ys))/sum(ys),
                range_coverage=statistics.mean(p*bounds[0] <= y <= p*bounds[1] for p,y in zip(ps,ys)))


def bounds(rows, pred):
    errors = sorted(r[3]/max(1,pred(r)) for r in rows)
    return [errors[math.floor(.05*(len(errors)-1))], errors[math.ceil(.95*(len(errors)-1))]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', type=Path, default=Path.home())
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--codex-limit', type=int, default=1200)
    args = parser.parse_args()
    rows = []
    for p in sorted((args.home/'.claude/projects').glob('*/*.jsonl')):
        rows.extend(claude(p))
    paths = sorted((args.home/'.codex/sessions').rglob('rollout-*'), key=lambda p:p.stat().st_mtime, reverse=True)
    seen = set()
    for p in paths[:args.codex_limit]:
        conversation = p.name.split('.jsonl')[0]
        if p.suffix in ('.zst', '.jsonl') and conversation not in seen:
            rows.extend(codex(p))
            seen.add(conversation)
    train = [r for r in rows if split(r) < 6]
    tune = [r for r in rows if split(r) == 6]
    calibration = [r for r in rows if split(r) == 7]
    test = [r for r in rows if split(r) >= 8]
    if not all((train,tune,calibration,test)):
        raise SystemExit('Insufficient completed conversations for independent fitting and validation.')
    models = {'pooled':fit(train)}
    for client in sorted({r[1] for r in train}):
        sub = [r for r in train if r[1] == client]
        validation = [r for r in tune if r[1] == client]
        if len({r[0] for r in sub}) < 15 or len({r[0] for r in validation}) < 5:
            continue
        specific = fit(sub)
        def loss(c):
            return sum(abs(predict(c,r)-r[3]) for r in validation)
        if loss(specific) < loss(models['pooled']):
            models[client] = specific
    def pred(r):
        return predict(models.get(r[1],models['pooled']),r)
    rate = sum(r[3] for r in train)/sum(sum(r[2][:3]) for r in train)
    def baseline(r):
        return rate*sum(r[2][:3])
    interval = bounds(calibration,pred)
    report = dict(version=1, features=FEATURES, coefficients=models, range_factors=interval,
                  validation=dict(tasks=len(rows),conversations=len({r[0] for r in rows}),
                                  split_tasks=list(map(len,[train,tune,calibration,test])),
                                  clients=dict(collections.Counter(r[1] for r in rows)),
                                  strict_tasks=dict(collections.Counter(r[1] for r in rows if r[4])),
                                  sparse_clients=sparse_sources(args.home),
                                  held_out=metrics(test,pred,interval),
                                  per_call_baseline=metrics(test,baseline,bounds(calibration,baseline))))
    args.output.write_text('globalThis.FsbSessionModel = '+json.dumps(report,indent=2)+';\n')
    print(json.dumps(report['validation'],indent=2))


if __name__ == '__main__':
    main()
