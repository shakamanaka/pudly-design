"""Analyze Claude stream-json captures: per StructuredOutput attempt, find why JSON failed."""
import json, sys, glob, os

D = os.path.dirname(os.path.abspath(__file__))

def analyze(path):
    blocks = {}          # content-block index -> {'name','id','buf'} for current message
    attempts = []        # finished tool_use attempts in order
    msg_stop = None
    results = {}
    final = None
    for line in open(path):
        try:
            d = json.loads(line)
        except Exception:
            continue
        t = d.get('type')
        if t == 'stream_event':
            e = d['event']; k = e.get('type')
            if k == 'message_start':
                blocks = {}; msg_stop = None
            elif k == 'content_block_start':
                cb = e.get('content_block', {})
                blocks[e['index']] = {'type': cb.get('type'), 'name': cb.get('name'), 'id': cb.get('id'), 'buf': []}
            elif k == 'content_block_delta':
                dl = e.get('delta', {})
                if dl.get('type') == 'input_json_delta' and e['index'] in blocks:
                    blocks[e['index']]['buf'].append(dl.get('partial_json', ''))
            elif k == 'message_delta':
                msg_stop = (e.get('delta') or {}).get('stop_reason')
                out = (e.get('usage') or {}).get('output_tokens')
                for b in blocks.values():
                    if b['name'] == 'StructuredOutput':
                        attempts.append({'id': b['id'], 'raw': ''.join(b['buf']), 'stop_reason': msg_stop, 'msg_output_tokens': out})
        elif t == 'user':
            for c in (d.get('message') or {}).get('content') or []:
                if isinstance(c, dict) and c.get('type') == 'tool_result':
                    content = c.get('content')
                    if isinstance(content, list):
                        content = ' '.join(x.get('text', '') for x in content if isinstance(x, dict))
                    results[c.get('tool_use_id')] = {'is_error': c.get('is_error'), 'content': str(content)[:300]}
        elif t == 'result':
            final = {k: d.get(k) for k in ('subtype', 'is_error', 'num_turns', 'duration_ms', 'total_cost_usd')}
            final['output_tokens'] = (d.get('usage') or {}).get('output_tokens')
    print(f'== {os.path.basename(path)} final={final}')
    for i, a in enumerate(attempts):
        raw = a['raw']
        r = results.get(a['id'], {})
        info = f"  attempt {i}: bytes={len(raw.encode())} stop_reason={a['stop_reason']} msg_out_tokens={a['msg_output_tokens']} tool_result_error={r.get('is_error')}"
        try:
            obj = json.loads(raw)
            ops = obj.get('operations') if isinstance(obj, dict) else None
            print(info + f" PARSE_OK ops={len(ops) if isinstance(ops, list) else '?'}")
        except json.JSONDecodeError as ex:
            pos = ex.pos
            ctx = raw[max(0, pos - 160):pos + 80]
            print(info + f" PARSE_FAIL: {ex.msg} at char {pos}/{len(raw)}")
            print('    context:', repr(ctx))
            print('    tail:', repr(raw[-160:]))
            ctrl = [(j, hex(ord(ch))) for j, ch in enumerate(raw) if ord(ch) < 0x20 and ch not in '\n\r\t']
            print('    raw control chars (not \\n\\r\\t):', ctrl[:5], 'count', len(ctrl))
            with open(f"{path}.attempt{i}.raw.json", 'w') as fh:
                fh.write(raw)
        if r and r.get('is_error') is not None:
            print('    tool_result:', r['content'][:200])

for p in sorted(glob.glob(os.path.join(D, 'stream-*.jsonl'))):
    analyze(p)
