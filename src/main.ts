import './style.css';

const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.innerHTML = `
    <main class="splash">
      <h1>UNO</h1>
      <p>Coming soon: humans vs. AI, right in your browser.</p>
    </main>
  `;
}
