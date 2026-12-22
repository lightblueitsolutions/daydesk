-- The first Product Admin's set-up link, for 7 days. Only its fingerprint is here, and the link opens nothing without the
-- Product ID. Later Product Admins are added, and reset, the same way: by a reviewed change (docs/runbook.md).
select app.invite_product_admin('d05782cdae2b13f9100d4fb775fef2e2ba72b4b023e64331298a1962424a7ac7');
