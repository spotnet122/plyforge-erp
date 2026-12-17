# PlyForge / SSM handover check

Use a **separate staging Worker and D1 database** with synthetic records. Do not point staging at production or import customer data for this exercise.

1. Open the public inquiry page in one session. Use a test name and staging-only number. At success, match the returned reference in a separate Sales/Owner staff session. Simulate a disconnected client or service error; confirm there is no success state and the form retains its inputs. The production inquiry page does not create browser-only receipts.
2. Approve a dummy contractor job worth ₹1,200. Record/allocate a ₹500 advance and ₹100 deduction. Confirm ₹1,200 is refused, ₹600 is allowed exactly once, and the job settles. Verify an unallocated credit is counted in the contractor-wide cap but cannot settle a specific job until allocated. Existing negative balances require reconciliation; no migration rewrites history.
3. Open the same factory snapshot in two staff sessions. Save separate dummy changes simultaneously. One write should be accepted; the stale write must show a conflict, not replace the winning save. Re-enter the rejected edit after checking the updated record.
4. Create a dummy quotation, print the proforma, create a sales order and print its order slip. Both are explicitly not tax invoices and do not post stock or accounts. Verify the layout using the customer's approved sample before handover. Current order-to-bill conversion remains full-order; agree any split-billing requirement separately.

From a checkout: `npm ci`, `npm test`, `npm run build`. Merge and deploy only after the staging acceptance passes and the owner approves production deployment.
