# PlyForge ERP · SSM Infratech

## Release and access

- Run `npm ci`, `npm test` and `npm run build` with Node 24. The database tests use Node's built-in SQLite support. [Handover checks](HANDOVER-TEST.md) cover two browsers and the local Worker.
- Deploy the built assets **and the Worker from the same revision** to Cloudflare. The ERP uses same-origin `/api` routes on the Worker. The Worker needs the existing `DB` binding, `ASSETS` and the private `SESSION_SECRET`. Keep the existing production secret and database. This revision needs no new tables on an initialized installation.
- GitHub Pages hosts the optional static demo. Pushing to `main` leaves the demo unchanged. To refresh it explicitly, use **Actions → Publish PlyForge demo to GitHub Pages → Run workflow**.
- Before switching, finish outstanding saves in both browsers. Save a database backup and download an application JSON copy under **Accounts & Studio → Themes & Profile → Data Backup & Restore**. The JSON contains business records. Database backups also preserve users, reset state and audit history. Store backups privately.
- On a **new, empty installation only**, initialize the tables in `worker/schema.sql`, supply a private `SETUP_TOKEN` and use it in the first Owner setup. Remove the bootstrap secret afterwards. Never put either secret in client code or Git.
- An existing Owner signs in with the existing account. In **Access**, verify the operator's phone and identity and use **Assign operator** for an existing account or **Create operator** for a new one. New accounts must change their temporary password. Suspend the existing operator before replacing them. Other roles cannot sign in. Their records remain in the database.
- Both seats handle everyday work. Owner manages accounts, reset codes, the full activity view, replacement of factory records and cloud backups. The operator sees their own activity. Access shows recent entries. Contractors and workers are business records.

## Daily run

1. Check **Overview** for open jobs, stock, dues and pending dispatch. Verify the factory profile, numbering prefixes, units, rates and opening balances before the first day. A legacy Non-GST prefix may still start with CH. Change the future prefix in the profile to NG- if appropriate. Historical numbers stay unchanged.
2. In **Purchase & Press**, add suppliers and materials such as Fanthi, Core and Face, or enter a custom item and unit. Enter the receipt once. Check accepted quantity, rejects, supplier document, GST selection, freight and amount paid. Enter supplier returns against the original receipt.
3. Register the finished SKU, dimensions and door specifications under **Godown Stock**. Enter the worker source and who bears the wage. Allocate hours by task under **Payroll & Haziri**. Mark attendance separately. Record company drying before issuing material where applicable.
4. Under **Contractor Jobs**, set the rate for the product and task, issue material and record output. Issued material remains company-owned. Account for each unit as used, returned, wasted or held. Resolve the remainder before approval. Inspect rejects, credit accepted stock and check the contractor ledger for advances and deductions before payment. Avoid entering labour already included in the contractor rate as a second company wage.
5. In **Sales & Billing**, quotation, proforma and order precede a sale. Choose GST Yes or No from the underlying transaction and supporting records. Keep all sales and purchases in the books. Non-GST is one bill type. It does not create a second receipt. Corrections and returns use the source document.
6. **Dispatch & Challan** records shipments against bills without deducting stock again. A separate delivery challan is for goods moving without a sale. Record its return or cancellation before processing the same stock as a sale. Check physical balances before posting.
7. Reconcile customer and supplier balances, returns, cash, bank, wages and expenses. Record actual movements once. A planned payment or collection is a forecast only. Review unknown payment modes and opening balances before relying on projected cash. Review tax classification and reports with the accountant before filing.
8. **Factory CEO** and **Analytics & Advisor** use recorded quantities, costs, stock history and rules. Estimates depend on input quality. Review proposed actions before making purchase, credit or payment decisions.

## Recovery

- Wait for database confirmation before printing or closing. If a save is interrupted, retry on the same device and account. A receipt prevents the same command posting twice. If another user saved first, download the pending changes, reload and reconcile against the shared records before re-entering missing work. Keep the draft private. A draft is not a factory backup.
- Cloud restores and workspace replacements create a pre-change checkpoint. Use the latest **Before CLOUD_RESTORE** entry to undo a mistaken cloud restore. Compare totals and stock before allowing new entries. Restoration changes factory records, while user accounts and audit history stay separate.
- The Worker reads older single-row records. Above the size threshold it stores registers in referenced pages within the existing D1 table. Keep the page rows together with their manifests and backups. Never copy or restore the main row alone. For rollback to an older Worker that cannot read pages, preserve the current D1 database, restore a compatible pre-release database copy in isolation and reconcile subsequent work first.
