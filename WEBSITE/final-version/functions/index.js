// Old links like https://www.melissaphotographyparis.fr/?lang=fr go to the right home page
// (_redirects cannot look at the query string). Anything else: the normal static page.
export function onRequest(ctx) {
  const lang = new URL(ctx.request.url).searchParams.get('lang');
  if (lang === 'fr' || lang === 'ar') return Response.redirect(new URL(`/${lang}/`, ctx.request.url).toString(), 301);
  return ctx.next();
}
