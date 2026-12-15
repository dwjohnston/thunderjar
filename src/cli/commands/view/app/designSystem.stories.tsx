/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The viewer's design system: styles.css's colour tokens and the classes the app builds from them.
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta: Meta = { title: "Design system" };
export default meta;

const TOKENS = ["--fg", "--muted", "--bg", "--surface", "--card", "--line", "--faint", "--hover", "--selected", "--accent", "--accent-fg", "--failed", "--complete", "--partial", "--running"];

export const Colours: StoryObj = {
  render: () => (
    <main>
      <h1>Colour tokens</h1>
      <table>
        <tbody>
          {TOKENS.map((token) => (
            <tr key={token}>
              <td style={{ width: 48 }}>
                <div style={{ width: 32, height: 32, background: `var(${token})`, border: "1px solid var(--line)" }} />
              </td>
              <td>
                <code>{token}</code>
              </td>
              <td className="muted">{getComputedStyle(document.documentElement).getPropertyValue(token)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  ),
};

export const Classes: StoryObj = {
  render: () => (
    <main>
      <h1>Classes</h1>
      <table>
        <thead>
          <tr>
            <th>Class</th>
            <th>Example</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><code>.muted</code></td>
            <td><span className="muted">Secondary text</span></td>
          </tr>
          <tr>
            <td><code>.detail</code></td>
            <td>12.3s<span className="detail">10.1s–14.5s</span></td>
          </tr>
          <tr>
            <td><code>.status-*</code></td>
            <td>
              <span className="status-complete">complete</span> · <span className="status-running">running</span> · <span className="status-failed">failed</span>
            </td>
          </tr>
          <tr>
            <td><code>.clean-*</code></td>
            <td>
              <span className="clean-all">5/5</span> · <span className="clean-some">3/5</span> · <span className="clean-none">0/5</span>
            </td>
          </tr>
          <tr>
            <td><code>.error</code></td>
            <td><span className="error">Something went wrong</span></td>
          </tr>
          <tr>
            <td><code>.chevron</code></td>
            <td>
              <table>
                <tbody>
                  <tr className="expandable"><td><span className="chevron">▶</span> Closed</td></tr>
                  <tr className="expandable open"><td><span className="chevron">▶</span> Open</td></tr>
                </tbody>
              </table>
            </td>
          </tr>
          <tr>
            <td><code>.tabs</code></td>
            <td>
              <nav className="tabs">
                <a href="#" className="active">Active</a>
                <a href="#">Inactive</a>
              </nav>
            </td>
          </tr>
          <tr>
            <td><code>button.link</code></td>
            <td><button type="button" className="link">Expand all</button></td>
          </tr>
          <tr>
            <td><code>a.button</code></td>
            <td>
              <a href="#" className="button">Groupings →</a> <a href="#" className="button primary">Compare 2 →</a>
            </td>
          </tr>
          <tr>
            <td><code>.crumb</code></td>
            <td>
              <p className="crumb">
                <a href="#">← Executions</a>
              </p>
            </td>
          </tr>
          <tr>
            <td><code>.stats</code> · <code>.stat</code></td>
            <td>
              <div className="stats">
                <div className="stat">
                  <span className="stat-label">Duration</span>
                  <span className="stat-value">12:09</span>
                </div>
                <div className="stat">
                  <span className="stat-label">Cost</span>
                  <span className="stat-value">$0.045</span>
                </div>
              </div>
            </td>
          </tr>
          <tr>
            <td><code>.card</code></td>
            <td>
              <div className="card" style={{ padding: 16 }}>A surface with a border and a shadow, e.g. around a table.</div>
            </td>
          </tr>
        </tbody>
      </table>
    </main>
  ),
};
