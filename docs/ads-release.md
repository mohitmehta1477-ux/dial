# Interior Home Expert · Meta campaigns

## Deployment

This is a source update for the existing Hostinger CRM with its social, ads and budget tables already installed. No new SQL or credential changes are required. Keep the current environment settings and private uploads. Do not reimport the bundled database files.

Merge the project contents into the repository root containing package.json. Keep the existing Hostinger build and start commands, npm run build:hostinger and npm start. The ads integration uses Marketing API v25.0 by default unless a newer API version is configured. META_MARKETING_VERSION can override the version for ad calls. Check permissions and provider compatibility with a test account before rollout.

## Prepare a campaign

1. Check Social Media & Marketing → Settings → API → Ad accounts. Compare the numeric billing account ID with Ads Manager. Disconnected accounts are excluded from the outside campaign list and report. Existing data is retained.
2. Go to Ad Campaigns. A Manager can choose Create campaign to prepare their own draft. Set the preparation deadline, which is separate from the ad delivery dates. The social department needs a different active Head to review the Manager’s work. A Super Admin can prepare and approve their own campaign. Heads can delegate through Assign campaign.
3. With Assign campaign, choose one employee per intended campaign. Each selected employee gets a separate task. The assignee opens it, selects Start work and prepares the draft.
4. For Meta, select a billing account and Page. The Instagram identity selector offers a linked profile when returned by Meta. Older connections may need refreshed permissions. Select Leads for an existing Instant Form, or Traffic for a website or CRM enquiry page. Make and publish the Instant Form in Meta first.
5. Set the category, budget, schedule in IST, audience, placement and creative. Upload the JPG or PNG under the editor before selecting it. A video uses an image as its cover. Additional settings include audiences, text variants, carousel cards and spend alerts. Review the saved details. The preview is illustrative.
6. Save and submit. A reviewer uses Start review and Approve campaign. A Manager preparing their own ad can launch after approval. A Super Admin using Create campaign selects Approve my campaign. Launch is a separate confirmation and can spend real money.

## Edit and monitor

- Open Edit / Manage from Ad Campaigns or Reports → Marketing & Ads. Reports show launched campaigns. The assignee edits an unlaunched draft. Return to draft clears approval and requires another submission. A partially created campaign with saved Meta IDs is protected from draft changes. Inspect it on Meta before retrying.
- Eligible managers can change a live Meta campaign name, pause or resume it, and request a daily budget change for CRM campaigns. A different reviewer must approve budget requests. Split campaigns support increases only. Use Meta Ads Manager to change live targeting, schedules, forms or creatives. Check live settings there after any external edits.
- For campaigns created outside this CRM, Head and Super Admin can rename eligible Meta campaigns or pause and resume supported campaigns. Outside campaigns have no task approval history here.
- A successful launch request does not guarantee Meta review, delivery or lead sync. Verify the selected account, Page, form and ad delivery status. Test one dummy lead, confirm a single Lead Desk record and check the intended owner before spending. Instant Forms webhook and WhatsApp setup remain separate. Avoid sending greetings to real customers during testing.

## Local checks

Use Node 24. The ads workflow tests use local SQLite with a MySQL query adapter and mocked Meta responses. Full database integration tests require a separate disposable MySQL test instance. Never point test cleanup at a production database.

```sh
node_modules/.bin/vitest run src/components/crm/social
node_modules/.bin/vitest run --config scripts/hostinger/vitest.config.ts scripts/hostinger/ads-workflow.test.ts scripts/hostinger/ads.integration.test.ts scripts/hostinger/growth.test.ts scripts/hostinger/meta-automation.test.ts scripts/hostinger/social-platforms.test.ts
```
