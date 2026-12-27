# Interior Home Expert | Meta Instant Forms

## Rollout

1. Back up MySQL. For an existing IHE-CRM-Mobile installation import mysql/meta-automation.sql once. It adds ihe_meta_jobs and ihe_meta_stop only. The same statements are appended to mysql/all-additive-tables.sql. Existing ads, notification, inbox, HR and sales tables must already be installed. Deploy the code using npm run build:hostinger and npm start. Keep the existing SOCIAL_CREDENTIALS_KEY.
2. In Social Media → API settings → Ad accounts connect Meta as Super Admin. The sign-in must have access to the Page, lead data and ad account. Assign CRM and person access in Leads Access Manager if customized. The app needs leads_retrieval and the ad connector's existing scopes. Confirm required access levels, business verification and app review with Meta. Use the same Meta app for Page and WhatsApp webhooks. Reconnect if the Page or its token is missing.
3. Set private Hostinger variables below, restart, then configure the Page webhook callback https://crm.interiorhomeexpert.com/api/public/social-webhook in Meta. Use the Meta app secret for SOCIAL_WEBHOOK_SECRET and a separate long random verification token matching Meta's verification field. Retain existing values when already configured for that app. Subscribe to Page leadgen and subscribe the app to the actual Page (pages_manage_metadata with Page access when required). Use the WhatsApp Business Account messages subscription for inbound STOP and delivery status. Keep any existing messaging subscriptions. The endpoint authenticates Meta's X-Hub-Signature-256 on the exact request bytes. It does not accept a generic Zapier token. Do not share app secrets, login passwords or bearer tokens with the agency.
4. Check the existing Hostinger scheduler even when the site is idle. POST /api/public/hostinger-lead-jobs with Authorization Bearer and HOSTINGER_LEAD_JOB_TOKEN every five minutes as in README. The server timer runs every minute while active. An incoming webhook saves work in MySQL before acknowledging and starts processing immediately. Processing can continue on the timer or scheduler after a restart. Reconcile against Meta Leads Center before launch and daily thereafter.
5. In Ad accounts expand Instant Forms · WhatsApp · Conversions. Configured means settings exist. Only an end-to-end test confirms live access.

## Private variables

Never put these in VITE variables, Git or screenshots. IDs are numeric, with no act_ prefix. Each page/form pair must appear exactly once. Replace placeholders, do not paste literal sample values. Set META_GRAPH_VERSION to a supported version for this app in vNN.0 form before deployment.

    META_LEAD_FORMS=PAGE_ID:FORM_ID:AD_ACCOUNT_ID
    SOCIAL_WEBHOOK_SECRET=<Meta app secret>
    SOCIAL_WEBHOOK_VERIFY_TOKEN=<private random token>
    META_GREETING=off
    WHATSAPP_PHONE_ID=<WhatsApp Cloud API phone number ID>
    WHATSAPP_TOKEN=<token with whatsapp_business_messaging>
    META_WA_RESIDENTIAL=<approved residential template name>
    META_WA_COMMERCIAL=<approved commercial template name>
    META_WA_LANGUAGE=en
    META_CONSENT_FIELD=whatsapp_opt_in
    META_CAPI=off
    META_DATASET_ID=<Meta dataset ID>
    META_CAPI_TOKEN=<dataset token>
    META_CAPI_FROM=<UTC ISO activation timestamp>
    META_CAPI_TEST_CODE=<Events Manager test code only during testing>

Separate additional form routes with commas. The configured forms are trusted intake sources, including test and organic submissions without an ad. Only enable forms owned by this business. One WhatsApp sender and one dataset serve all configured forms. Removing a route prevents new webhook intake for it. Existing campaign polling still applies. Turning greeting or CAPI off pauses future sends of that type. In-flight sends cannot be recalled.

## Form fields and consent

Use full_name, phone_number, email, city or location, space_type (Residential or Commercial), budget, timeline and sq_ft. Use the exact field keys returned by Meta. Numeric budget in INR and area in square feet populate budget and area_sqft. Ranges remain in notes. Space type populates property_type. Timeline and ad name remain available in notes and the intake record. source holds the campaign name. provider + external_id in hostinger_ads_leads prevents a second import. Existing enquiryOwner matches phone or email and otherwise rotates among eligible sales staff. No eligible owner causes retry and an admin alert.

Use a dedicated optional Yes/No question offering contact from Interior Home Expert via WhatsApp. Keep evidence of the wording and respect withdrawal. A disclaimer checkbox alone does not populate field_data. Only a single affirmative Yes, true or 1 in the configured answer field qualifies. The code sends one greeting per new submission ID, only to valid Indian mobile numbers, no later than an hour after submission. STOP, UNSUBSCRIBE, OPT OUT, CANCEL or बंद via the subscribed WhatsApp number suppress further automatic greetings. Honor opt-outs from other channels by adding the normalized number (91 plus ten digits) to ihe_meta_stop with stopped_at in UTC before sending. Disable greetings until prior opt-outs are reconciled.

Use two approved text-only templates with no variables and matching language. No automatic template creation, sender onboarding, number migration, coexistence activation or chat-history transfer occurs. Confirm sender eligibility with Meta before changing the existing number. Enable META_GREETING=on only after approval and consent checks.

## Acceptance tests

- With both send switches off, submit a dummy lead via Meta's Lead Ads Testing Tool. Verify the Page/form matched, one Lead Desk record, owner notification, fields and the last six lead ID digits in Ad accounts. No ad ID is needed. These are real CRM entries. Use a private test database and controlled data.
- Refresh figures and redeliver the same lead ID. Confirm one record and no duplicate greeting. A new ID with the same contact should route to the original salesperson. A campaign that syncs later can attach to the previously unlinked record.
- On a test phone with explicit permission, enable greetings and submit fresh residential and commercial leads. Check accepted then delivered. Repeat with No consent and STOP. No automatic message should follow. Past imports are not replayed on activation.
- Use Events Manager Test Events, configure a test dataset and META_CAPI_FROM before the test, then enable META_CAPI=on. Qualified follows leads.status qualified, SiteVisitBooked follows an approved project site_visit_requests entry, Converted follows creation of a root project. This CRM can qualify and create a project on the same advance payment. A follow-up alone is not a booking. Each stage is sent once per managed Meta lead ID with stable event_id. Verify the events in Meta and map them to the intended funnel. No phone or email is included. Remove the test code and set a new UTC activation time before production. Test events already recorded as done are not resent.
- Verify restart recovery, failed permissions, alerts and the scheduler on Hostinger. No live Meta or WhatsApp credentials are included.

## Recovery and limits

A job retries after 1, 2, 4, 8 and 16 minutes on temporary errors. Super Admin receives first and final failure alerts. After correcting the cause use Retry on failed jobs. An interrupted or ambiguous WhatsApp send goes to review instead of sending a duplicate. Check delivery with Meta before any manual contact. Accepted is not proof of delivery. The monitor shows up to 50 records, issues first. Never delete queue rows to force retries.

Normal ad sync is a backup for missed webhook events. It is bounded by connected account access, Page and form discovery limits (10 Pages and 25 forms per Page for external sync) and up to ten pages of 100 leads per form read. It cannot guarantee recovery for every historic form. Check Meta against Lead Desk and investigate missing lead IDs promptly. Restricted permissions can skip forms. Keep a separate retention and deletion policy for lead metadata and consent records.
