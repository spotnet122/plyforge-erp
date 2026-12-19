# PlyForge / SSM handover check

Use a **separate staging Worker and D1 database** with synthetic records. Do not point staging at production or import customer data for this exercise.

1. Open the public inquiry page in one session. Use a test name and staging-only number. At success, match the returned reference in a separate Operator or Owner session. Simulate a disconnected client or service error; confirm there is no success state and the form retains its inputs. The production inquiry page does not create browser-only receipts.
2. Approve a dummy contractor job worth ₹1,200. Record/allocate a ₹500 advance and ₹100 deduction. Confirm ₹1,200 is refused, ₹600 is allowed exactly once, and the job settles. Verify an unallocated credit is counted in the contractor-wide cap but cannot settle a specific job until allocated. Existing negative balances require reconciliation; no migration rewrites history.
3. Open the same factory snapshot in two staff sessions. Save separate dummy changes simultaneously. One write should be accepted; the stale write must show a conflict, not replace the winning save. Re-enter the rejected edit after checking the updated record.
4. Create a dummy quotation, print the proforma, create a sales order and print its order slip. Both are explicitly not tax invoices and do not post stock or accounts. Verify the layout using the customer's approved sample before handover. Current order-to-bill conversion remains full-order; agree any split-billing requirement separately.

5. Use Owner **Access** to assign one operator. Check that a third login, a legacy role, an operator reset of the factory and an operator restore are refused. Confirm suspension ends the operator session.
6. Receive Fanthi, record drying, issue a job and inspect the company total across both locations. Reconcile consumption, waste, return and held stock. Confirm the remaining balance blocks approval. Check the contractor rate, accepted pieces and payment before closing.
7. Verify GST and Non-GST print titles and both entries in the combined register. Compare a separate challan and its return with a billed shipment. Reconcile stock and confirm there is no second invoice or duplicate stock deduction.
8. On a disposable local database use `wrangler d1 execute DB --local --file=worker/schema.sql` and `wrangler dev --local` with local-only secrets. Test a backup larger than 2 MB, a new entry, restore, search and undo. Production credentials and customer data should stay out of this check.

See [Operations](OPERATIONS.md) for rollout, account activation and recovery.

From a checkout: `npm ci`, `npm test`, `npm run build`. Merge and deploy only after the staging acceptance passes and the owner approves production deployment.
