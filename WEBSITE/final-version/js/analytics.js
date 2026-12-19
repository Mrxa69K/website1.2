/* PostHog analytics for melissaphotographyparis.fr
   - Before the visitor answers the cookie banner: anonymous page views only, kept in memory
     (nothing stored on the device, no cookie).
   - After "Accept" (analytics): normal persistence and session replay (all form fields masked).
   - After "Refuse": PostHog stays in memory-only mode, no replay.
   The project key is public by design (it can only send events, not read them). */
(function () {
  var KEY = 'phc_uctvmmKWuLd9R5kbcg9CyQdAU74gmKLKKsKYqJhSkAUL';
  var HOST = 'https://eu.i.posthog.com';
  if (!KEY) return;

  // official PostHog loader
  !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);

  posthog.init(KEY, {
    api_host: HOST,
    person_profiles: 'identified_only',
    persistence: 'memory',
    capture_pageview: true,
    capture_pageleave: true,
    disable_session_recording: true,
    session_recording: { maskAllInputs: true }
  });
  try { posthog.register({ site_language: document.documentElement.lang || 'en' }); } catch (e) { /* ignore */ }

  // Google Ads tag (AW-18628516399) with Consent Mode v2: everything "denied" until the visitor
  // accepts the "marketing" cookies; before that Google only gets cookieless pings.
  var ADS = 'AW-18628516399';
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { dataLayer.push(arguments); };
  gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500 });
  gtag('js', new Date());
  gtag('config', ADS);
  (function () { var g = document.createElement('script'); g.async = true; g.src = 'https://www.googletagmanager.com/gtag/js?id=' + ADS; document.head.appendChild(g); })();

  // called by js/cookieconsent-config.js whenever the visitor answers the banner
  window.mpAnalytics = {
    adsConsent: function (marketing) {
      var v = marketing ? 'granted' : 'denied';
      gtag('consent', 'update', { ad_storage: v, ad_user_data: v, ad_personalization: v });
    },
    // a booking request was really sent: counts as a Google Ads conversion (200 EUR)
    // a paid online booking passes its real total and its id (so Google never counts it twice)
    leadSent: function (value, id) {
      var ev = { send_to: ADS + '/7P9dCIKm-MkdEK-04rJF', value: Number(value) > 0 ? Number(value) : 200, currency: 'EUR' };
      if (id) ev.transaction_id = String(id);
      try { gtag('event', 'conversion', ev); } catch (e) { /* ignore */ }
    },
    consent: function (analytics) {
      if (analytics) {
        posthog.set_config({ persistence: 'localStorage+cookie', disable_session_recording: false });
        posthog.startSessionRecording();
      } else {
        posthog.stopSessionRecording();
        posthog.set_config({ persistence: 'memory', disable_session_recording: true });
      }
    },
    track: function (event, props) {
      try { posthog.capture(event, props || {}); } catch (e) { /* ignore */ }
    }
  };
})();
