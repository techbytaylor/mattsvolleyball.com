// The build supplies usable links without JavaScript. A night may briefly
// reopen between builds, so refresh availability without touching navigation.
const originals = new WeakMap();

function setDestination(link, label, href, external) {
  link.textContent = label;
  link.href = href;
  if (external) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  } else {
    link.removeAttribute('target');
    link.removeAttribute('rel');
  }
}

function updateNight(card, data) {
  if (!originals.has(card)) originals.set(card, [...card.childNodes]);
  const original = originals.get(card);
  const day = card.dataset.registrationNight;
  const open = data.openNights.includes(day);
  const links = original.filter(node => node.nodeType === 1)
    .flatMap(node => [...node.querySelectorAll('[data-signup-label]')]);
  const forms = data.openForms.filter(form => form.day === day.toLowerCase());
  const unchanged = card.dataset.known === 'true' && open === (links.length > 0)
    && links.length === forms.length && links.every(link => forms.some(form => form.url === link.href));

  if (unchanged) {
    if (card.firstChild !== original[0]) card.replaceChildren(...original);
    return;
  }

  // Keep the night-specific destination when the set of open forms changes.
  const item = document.createElement(open ? 'a' : 'span');
  if (open) {
    item.className = 'btn-primary block text-center';
    setDestination(item, 'Check ' + day + ' availability on TeamLinkt', card.dataset.nightUrl, true);
  } else {
    item.className = 'block text-center font-semibold text-ocean-700';
    item.textContent = data.regStatus === 'coming-soon' ? 'Registration Coming Soon' : 'Registration Closed';
  }
  card.replaceChildren(item);
}

async function updateRegistrationCTA() {
  const actions = document.querySelectorAll('[data-registration-action]');
  const nights = document.querySelectorAll('[data-registration-night]');
  if (!actions.length && !nights.length) return;
  try {
    const response = await fetch('/api/registration-status');
    if (!response.ok) return;
    const data = await response.json();
    if (!data.registrationKnown || !Array.isArray(data.openNights) || !Array.isArray(data.openForms)) return;

    const open = data.hasOpenRegistration;
    const names = data.openNights.join(', ');
    const changed = [...actions].some(link => link.dataset.builtNights !== names);
    for (const link of actions) {
      if (open) {
        setDestination(link, names ? 'Register: ' + names : 'Register', data.registrationPageUrl, true);
      } else {
        setDestination(link, 'View Schedule', '/leagues/schedule/', false);
      }
    }
    for (const card of nights) updateNight(card, data);
    for (const summary of document.querySelectorAll('[data-registration-summary]')) {
      if (!originals.has(summary)) originals.set(summary, summary.textContent);
      if (!changed) {
        summary.textContent = originals.get(summary);
        continue;
      }
      summary.textContent = open
        ? (names ? 'Open for registration: ' + names : 'Registration is open.')
        : 'Check the schedule for your next match and court.';
    }
  } catch (error) {
    console.error('Could not refresh registration availability', error);
  }
}

document.addEventListener('DOMContentLoaded', updateRegistrationCTA);
setInterval(updateRegistrationCTA, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateRegistrationCTA();
});
