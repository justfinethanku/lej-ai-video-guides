import test from "node:test";
import assert from "node:assert/strict";
import {
  checkRepo,
  checkSourceAgainstRatchet,
  countNonDirectiveComments,
} from "../scripts/comment-ratchet.mjs";

test("comment ratchet accepts tool directives, URLs, and regex literals", () => {
  const js = [
    "#!/usr/bin/env node",
    "// eslint-disable-next-line no-console",
    "// @ts-expect-error intentional",
    "const url = 'https://example.com//not-a-comment';",
    "const re = /https:\\/\\/example/g;",
  ].join("\n");
  assert.deepEqual(countNonDirectiveComments("new.ts", js), { comments: 0, lines: 0 });

  const py = [
    "#!/usr/bin/env python3",
    "# coding: utf-8",
    "import mod  # noqa: E402",
    "url = 'https://example.com/#frag'",
  ].join("\n");
  assert.deepEqual(countNonDirectiveComments("new.py", py), { comments: 0, lines: 0 });
});

test("comment ratchet catches JSX comments and comments after self-closing tags", () => {
  const tsx = [
    "export function A(p: any) { return <Child {...p} />; }",
    "export function B() {",
    "  // unbudgeted line",
    "  return <div>{/* jsx comment */}</div>;",
    "}",
  ].join("\n");
  assert.deepEqual(countNonDirectiveComments("comp.tsx", tsx), { comments: 2, lines: 2 });
  assert.equal(checkSourceAgainstRatchet("comp.tsx", tsx, {}).length, 2);
});

test("comment ratchet rejects new files and multi-line growth of one-line budgets", () => {
  assert.equal(
    checkSourceAgainstRatchet("fresh.mjs", "// new comment\nexport const x = 1;\n", {}).length,
    2,
  );
  const oneLine = "// single invariant\nexport const x = 1;\n";
  assert.deepEqual(checkSourceAgainstRatchet("kept.mjs", oneLine, { "kept.mjs": 1 }), []);

  const twoLines = "// line one\n// line two\nexport const x = 1;\n";
  const errs = checkSourceAgainstRatchet("kept.mjs", twoLines, { "kept.mjs": 1 });
  assert.equal(errs.length, 1);
  assert.match(errs[0], /lines exceed ratchet limit 1/);
});

test("comment ratchet scans inline script, style, CSS, and SQL comments", () => {
  const html = "<!-- html --><style>/* css */</style><script>// js\n</script>";
  assert.deepEqual(countNonDirectiveComments("page.html", html), { comments: 3, lines: 3 });
  const sql = "select '-- not a comment';\n-- real sql comment\n";
  assert.deepEqual(countNonDirectiveComments("schema.sql", sql), { comments: 1, lines: 1 });
});

test("repository passes the checked-in comment ratchet", () => {
  assert.deepEqual(checkRepo(), []);
});
