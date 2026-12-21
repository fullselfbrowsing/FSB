/**
 * Main API orchestrating all memory layer components.
 *
 * Provides:
 *   - search(query, filters, options) -- retrieve relevant memories
 *   - update(id, data) / delete(id) -- modify/remove
 *   - consolidate() -- merge duplicates, cleanup stale entries
 *   - getStats() -- storage utilization info
 */

class MemoryManager {
  constructor() {
    this._storage = memoryStorage;
    this._retriever = memoryRetriever;
    this._consolidator = null; // set by memory-consolidator.js
  }

  /**
   * Search for relevant memories
   * @param {string} query
   * @param {{ domain?: string, taskType?: string, tags?: string[], type?: string }} filters
   * @param {{ topN?: number, minScore?: number }} options
   * @returns {Promise<Object[]>}
   */
  async search(query, filters = {}, options = {}) {
    const results = await this._retriever.search(query, filters, options);

    // Record access for retrieved memories
    for (const memory of results) {
      this._storage.recordAccess(memory.id).catch(() => {}); // fire-and-forget
    }

    return results;
  }

  /**
   * Update a specific memory
   * @param {string} id
   * @param {Object} updates
   * @returns {Promise<boolean>}
   */
  async update(id, updates) {
    return this._storage.update(id, updates);
  }

  /**
   * Delete a specific memory
   * @param {string} id
   * @returns {Promise<boolean>}
   */
  async delete(id) {
    return this._storage.delete(id);
  }

  /**
   * Delete all memories
   * @returns {Promise<boolean>}
   */
  async deleteAll() {
    return this._storage.deleteAll();
  }

  /**
   * Get all memories (for browsing/export)
   * @returns {Promise<Object[]>}
   */
  async getAll() {
    return this._storage.getAll();
  }

  /**
   * Run consolidation: merge duplicates, cleanup stale entries
   * @returns {Promise<Object>} { merged, deleted, total }
   */
  async consolidate() {
    let result;
    if (!this._consolidator) {
      // Consolidator not yet loaded (Phase 4)
      // Fallback: just do basic stale cleanup
      result = await this._basicCleanup();
    } else {
      result = await this._consolidator.consolidateAll();
    }

    return result;
  }

  /**
   * Basic cleanup: remove memories older than 90 days with <2 accesses
   */
  async _basicCleanup() {
    const memories = await this._storage.getAll();
    const now = Date.now();
    const NINETY_DAYS = 90 * 24 * 60 * 60 * 1000;

    let deleted = 0;
    for (const memory of memories) {
      const age = now - memory.createdAt;
      if (age > NINETY_DAYS && memory.accessCount < 2) {
        await this._storage.delete(memory.id);
        deleted++;
      }
    }

    return { merged: 0, deleted, total: memories.length - deleted };
  }

  /**
   * Get storage stats
   * @returns {Promise<Object>}
   */
  async getStats() {
    return this._storage.getStats();
  }

  /**
   * Set the consolidator (called when memory-consolidator.js loads)
   */
  setConsolidator(consolidator) {
    this._consolidator = consolidator;
  }
}

// Singleton
const memoryManager = new MemoryManager();

if (typeof self !== 'undefined') {
  self.MemoryManager = MemoryManager;
  self.memoryManager = memoryManager;
}
