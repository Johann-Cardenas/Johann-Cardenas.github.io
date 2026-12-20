/* ============================================================
   Cutline — undo/redo by snapshots.

   The project document is a few kilobytes, so each step stores the
   whole document as a JSON string rather than a diff: nothing to get
   wrong, and restoring is one parse. Continuous gestures (a slider
   drag) pass a coalesce key so they land as ONE undo step.
   ============================================================ */

export class History {
    constructor(limit = 400) {
        this.limit = limit;
        this.undoStack = [];
        this.redoStack = [];
        this.lastKey = null;
        this.lastTime = 0;
    }

    /** Record the state BEFORE a change. */
    push(snapshot, label, coalesceKey = null, now = Date.now()) {
        if (coalesceKey && coalesceKey === this.lastKey && now - this.lastTime < 800 && this.undoStack.length) {
            this.lastTime = now;
            this.redoStack.length = 0;
            return false;
        }
        this.undoStack.push({ snapshot, label });
        if (this.undoStack.length > this.limit) this.undoStack.shift();
        this.redoStack.length = 0;
        this.lastKey = coalesceKey;
        this.lastTime = now;
        return true;
    }

    undo(current) {
        const e = this.undoStack.pop();
        if (!e) return null;
        this.redoStack.push({ snapshot: current, label: e.label });
        this.lastKey = null;
        return e;
    }

    redo(current) {
        const e = this.redoStack.pop();
        if (!e) return null;
        this.undoStack.push({ snapshot: current, label: e.label });
        this.lastKey = null;
        return e;
    }

    get canUndo() { return this.undoStack.length > 0; }
    get canRedo() { return this.redoStack.length > 0; }
    get labels() { return this.undoStack.map((e) => e.label); }
    clear() { this.undoStack.length = 0; this.redoStack.length = 0; this.lastKey = null; }
}
