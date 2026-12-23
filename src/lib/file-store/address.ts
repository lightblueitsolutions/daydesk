/** Where the private file store is, for the server and for the rules in next.config.ts. Nothing where it isn't set up. */
export function storeOrigin() {
  // FILE_STORE_ADDRESS is only for the automatic tests, which have a stand-in.
  const { FILE_STORE_ADDRESS, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  return FILE_STORE_ADDRESS || (account ? `https://${account}.r2.cloudflarestorage.com` : undefined);
}
