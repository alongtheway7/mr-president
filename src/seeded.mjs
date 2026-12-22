// Repeatable randomness. The same key always gives the same result, so the world does not depend on tick size.
export function seedOf(text) {
  let value = 2166136261;
  for (const character of String(text)) value = Math.imul(value ^ character.codePointAt(0), 16777619);
  // A final mix, so that keys that differ only in their last character are not close together.
  value ^= value >>> 15;
  value = Math.imul(value, 2246822519);
  value ^= value >>> 13;
  value = Math.imul(value, 3266489917);
  return (value ^ (value >>> 16)) >>> 0;
}

// A number from 0 up to 1.
export const chance = key => seedOf(key) / 4_294_967_296;

// A stream of numbers from 0 up to 1.
export function stream(key) {
  let state = seedOf(key);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export const pick = (list, number) => list[Math.min(list.length - 1, Math.floor(number * list.length))];
