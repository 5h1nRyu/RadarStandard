import './app/style.css';
import { Application } from './app/application.ts';
import { installProtocol } from './export/protocol.ts';
import './studio/bridge.ts';
import { durationOf } from './model/timeline.ts';

const query = new URLSearchParams(location.search);
if (window.renderSource)
  window.__VIDEO_EXPORT_REQUEST__ = {
    fps: 60,
    seed: 12345,
    deviceScaleFactor: 1,
    viewport: { width: 1920, height: 1080 },
    output: { width: 1920, height: 1080 },
  };
const app = new Application(document.querySelector<HTMLElement>('#app')!);
installProtocol(app);
if (window.renderSource) {
  window.studioReady = (async () => {
    const { unpack, prepare } = await import('./studio/files.ts');
    const { doc, files } = unpack(await window.renderSource!());
    await app.ready;
    await app.load(() => prepare(doc, files));
    await document.fonts.ready;
    window.renderAt = async (t) => {
      app.timeMs = t;
      await app.render();
    };

    const data = app.project!.data;
    const playerIds = new Set(doc.data.records.map((p) => p.id));
    if (doc.flat && !playerIds.size) playerIds.add('preview');
    let offset = 0;
    const players: number[] = [];
    for (const row of data.records) {
      offset += row.duration ?? data.defaultDuration;
      if (playerIds.has(row.id)) players.push(Math.max(0, offset - 1));
    }
    return { duration: durationOf(data), players };
  })();
} else if ((window.desktop || query.has('studio')) && !app.exporting) {
  void import('./studio/ui.ts').then(({ start }) => start(app)).catch(app.report);
}
