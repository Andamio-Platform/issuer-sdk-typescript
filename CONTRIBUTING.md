# Contributing

## Client methods

`@andamio/issuer-server` has one method per Issuer API operation, plus the
flows a transaction needs (`submit`, `check`, `wait`,
`accounts.getOrCreate`), which are built in `flows.ts` and span several
operations. Every operation method follows these rules.

- **Names are the API's.** Inputs and results use the contract's field names
  unchanged (`course_id`, `unsigned_tx`), and a response body is returned as
  the API sends it. The SDK never renames a field.
- **One input object, then options.** A method takes one object holding the
  operation's path parameters, query parameters and body fields side by side,
  then an optional `RequestOptions` last:
  `courses.learners({ course_id, page }, { signal })`. The input is optional
  when every field in it is. An operation with no input takes only the
  options: `config({ signal })`.
- **Grouped by resource, named by what they return.** Reads sit under the
  path's first segment (`courses`, `accounts`, `addresses`) and are named after
  the resource they return (`courses.learners`, `courses.teacherStats`).
  `config()` and `quota()` stay at the top, beside the flows `submit`,
  `check` and `wait`.
- **Builds are verbs under `build`.** A transaction build is
  `build.<verb><Noun>` (`build.createCourse`, `build.approveEvidence`) and
  returns the response body plus `pending`, the record a wait needs.
- **Page-numbered lists get `all()`.** It yields items one at a time and
  fetches pages as they are needed. Cursor-paged lists (`accounts.activity`)
  do not get one.

## Adding an operation

When the contract gains an operation:

1. Copy the new contract to `contract/issuer_swagger.json` and run
   `npm run generate`.
2. Add the operation to `operations` in
   `packages/issuer-server/src/operations.ts`. `operations.test.ts` fails until
   its id, method, path and query names match the contract.
3. Add its method to `Issuer` and `createIssuer` in
   `packages/issuer-server/src/client.ts`, and a case to `cases` in
   `client.test.ts`, which fails until every operation has a method.
4. Export any new model from `packages/issuer-server/src/index.ts`
   (`contract.test.ts` fails until it is). A new runtime export from
   `index.ts` also needs a `serverOnly` stub in `browser.ts`, or the pack
   check fails.
