// Shown on the static (GitHub Pages) build, which has no server for the webinar room.
import './styles/site.css';
import './styles/live.css';

const base = import.meta.env.BASE_URL;
document.getElementById('main').innerHTML = `
  <section class="ended">
    <p class="eyebrow">Elev8 Live</p>
    <h1>The webinar room is not switched on yet.</h1>
    <p>Elev8 Live needs a server to connect hosts and attendees, and this version of the site does not have one yet. Please check back soon.</p>
    <div class="actions">
      <a class="btn btn-light" href="${base}">Back to the team site</a>
      <a class="btn btn-outline" href="${base}outreach.html">See our outreach</a>
    </div>
  </section>`;
