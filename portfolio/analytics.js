// PostHog product analytics for the portfolio.
//
// Loaded as an ES module from index.html. The project key is not in this file:
// it lives in <meta name="posthog-project-key"> in index.html, so nothing secret
// is committed here. The SDK is imported through the page's import map, which
// points at ./vendor/posthog.mjs — a copy of node_modules/posthog-js/dist/module.mjs
// (refresh it with `npm run vendor:posthog` after upgrading the package).
import posthog from 'posthog-js';

const CONSENT_KEY = 'portfolio-analytics-consent';
const KEY_META = 'meta[name="posthog-project-key"]';

const apiKey = (document.querySelector(KEY_META)?.content || '').trim();

const banner = document.getElementById('consent');
const acceptBtn = document.getElementById('consentAccept');
const declineBtn = document.getElementById('consentDecline');
const resetBtn = document.getElementById('consentReset');

let started = false;

function readConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY);
  } catch (err) {
    return null;
  }
}

function writeConsent(value) {
  try {
    localStorage.setItem(CONSENT_KEY, value);
  } catch (err) {
    /* storage blocked: the choice just won't be remembered */
  }
}

function trackingAllowedByBrowser() {
  // Respect Do Not Track / Global Privacy Control before we ever ask.
  return navigator.doNotTrack !== '1' && navigator.globalPrivacyControl !== true;
}

function showBanner() {
  if (!banner) return;
  banner.hidden = false;
}

function hideBanner() {
  if (!banner) return;
  banner.hidden = true;
}

function capture(event, properties) {
  try {
    posthog.capture(event, properties);
  } catch (err) {
    /* analytics must never break the page */
  }
}

// --- the journey: landing → a project read → contact → cold email drafted ---

function wireJourneyEvents() {
  // "Seen" means the block reached the upper half of the viewport, which works
  // for sections and project cards that are taller than the screen.
  const reachedViewport = { threshold: 0, rootMargin: '0px 0px -50% 0px' };

  const seenSections = new Set();
  const sectionObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const section = entry.target.id;
      if (!section || seenSections.has(section)) return;
      seenSections.add(section);
      capture('portfolio_section_viewed', { section });
    });
  }, reachedViewport);
  document.querySelectorAll('main section[id]').forEach((el) => sectionObserver.observe(el));

  const projectObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      projectObserver.unobserve(entry.target);
      const heading = entry.target.querySelector('h3')?.textContent.trim() || 'unknown';
      capture('project_viewed', { project: heading.split('\u2014')[0].trim() });
    });
  }, reachedViewport);
  document.querySelectorAll('.project').forEach((el) => projectObserver.observe(el));

  const form = document.getElementById('coldForm');
  if (form) {
    let composerStarted = false;
    form.addEventListener('input', () => {
      if (composerStarted) return;
      composerStarted = true;
      capture('cold_email_started');
    });

    form.addEventListener('submit', () => {
      const name = document.getElementById('cfName')?.value.trim() || '';
      const email = document.getElementById('cfEmail')?.value.trim() || '';
      const message = document.getElementById('cfMsg')?.value.trim() || '';

      if (!message) {
        capture('cold_email_validation_failed');
        return;
      }

      // The form is the only place we learn who the visitor is, so it is where
      // they become a known person in PostHog (returning visitors keep the same
      // stored distinct id, so funnels and retention stay joined up).
      if (email) {
        try {
          posthog.identify(email, {
            name: name || undefined,
            identified_from: 'cold_email_form',
          });
        } catch (err) {
          /* ignore */
        }
      }

      capture('cold_email_drafted', {
        has_name: Boolean(name),
        has_email: Boolean(email),
        message_length: message.length,
        identified: Boolean(email),
      });
    });
  }

  document.querySelectorAll('#contact a[href]').forEach((link) => {
    const href = link.getAttribute('href') || '';
    const channel = href.startsWith('mailto:')
      ? 'email'
      : href.includes('linkedin.com')
        ? 'linkedin'
        : href.includes('github.com')
          ? 'github'
          : null;
    if (!channel) return;
    link.addEventListener('click', () => capture('contact_link_clicked', { channel }));
  });
}

function enableAnalytics() {
  if (started || !apiKey) return;
  started = true;
  posthog.init(apiKey, {
    person_profiles: 'identified_only',
    capture_pageview: true,
    capture_pageleave: true,
    disable_session_recording: true,
    respect_dnt: true,
  });
  wireJourneyEvents();
  capture('analytics_consent_given');
}

// --- consent wiring ---

if (apiKey && trackingAllowedByBrowser()) {
  const stored = readConsent();
  if (stored === 'granted') {
    enableAnalytics();
  } else if (stored !== 'denied') {
    showBanner();
  }

  acceptBtn?.addEventListener('click', () => {
    writeConsent('granted');
    hideBanner();
    enableAnalytics();
  });

  declineBtn?.addEventListener('click', () => {
    writeConsent('denied');
    hideBanner();
  });

  resetBtn?.addEventListener('click', () => {
    writeConsent('');
    if (started) {
      try {
        posthog.opt_out_capturing();
      } catch (err) {
        /* ignore */
      }
    }
    showBanner();
  });
}
