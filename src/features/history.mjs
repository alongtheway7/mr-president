// Plays the historical timelines. See ../timelines/engine.mjs.
import { addPoints } from '../watcher/acts.mjs';
import { advanceTimeline } from '../timelines/engine.mjs';

// What a god learns from seeing a timeline through, on top of what they earned on the way.
export const lessonOf = summary => 150 + (summary.score ?? 0) * 3;

export default {
  id: 'history',
  advance(world, ctx) {
    advanceTimeline(world, ctx, summary => {
      // What comes after is a new age.
      delete world.era;
      if (!world.watcher) return;
      const points = lessonOf(summary);
      summary.points = Math.round(points * (world.watcher.god.rate ?? 1));
      addPoints(world, world.watcher.god, points);
      world.watcher.finished = world.timeline.id;
    });
  },
};
