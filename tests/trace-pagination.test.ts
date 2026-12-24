import { describe, expect, it } from "vitest";
import { mergeTraceEvents } from "../src/components/useEventArchive";
const event = (seq:number, title=`event ${seq}`) => ({
  _id: `run-e-${seq}`, seq, title, timestamp:seq*10, kind:"lifecycle", detail:"",
});
describe("trace window merge", () => {
  it("deduplicates overlapping earlier and current windows and keeps order", () => {
    const rows = mergeTraceEvents([event(1),event(2),event(3)], [event(3,"updated"),event(4)]);
    expect(rows.map(row=>row.seq)).toEqual([1,2,3,4]);
    expect(rows[2].title).toBe("updated");
  });
  it("retains the newest 1600 events so a long trace stays bounded", () => {
    const rows=mergeTraceEvents(Array.from({length:1700},(_,i)=>event(i+1)));
    expect(rows).toHaveLength(1600);
    expect(rows[0].seq).toBe(101);
    expect(rows.at(-1)?.seq).toBe(1700);
  });
});
