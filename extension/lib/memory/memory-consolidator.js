/**
 * Clean-up of the memory store: removes entries nobody has read in 90 days and
 * merges duplicates.
 */

class MemoryConsolidator {
  constructor(storage) {
    this._storage = storage || memoryStorage;

    // Stale memory criteria
    this._staleAgeDays = 90;
    this._staleMinAccesses = 2;
  }

  /**
   * Run full consolidation across all memories
   * @returns {Promise<{ merged: number, deleted: number, total: number }>}
   */
  async consolidateAll() {
    const memories = await this._storage.getAll();
    let merged = 0;
    let deleted = 0;

    // Pass 1: Remove stale memories
    const now = Date.now();
    const staleThreshold = this._staleAgeDays * 24 * 60 * 60 * 1000;

    for (const memory of memories) {
      const age = now - memory.createdAt;
      if (age > staleThreshold && memory.accessCount < this._staleMinAccesses) {
        await this._storage.delete(memory.id);
        deleted++;
      }
    }

    // Pass 2: Find and merge duplicates
    // Group by domain + type for efficient comparison
    const groups = {};
    const remainingMemories = await this._storage.getAll();

    for (const memory of remainingMemories) {
      const key = `${memory.metadata?.domain || '_'}:${memory.type}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(memory);
    }

    for (const [groupKey, group] of Object.entries(groups)) {
      if (group.length < 2) continue;

      const isTaskGroup = groupKey.endsWith(':task');

      // Compare each pair within the group
      const toDelete = new Set();
      for (let i = 0; i < group.length; i++) {
        if (toDelete.has(group[i].id)) continue;
        for (let j = i + 1; j < group.length; j++) {
          if (toDelete.has(group[j].id)) continue;

          let shouldMerge = false;

          if (isTaskGroup) {
            // Task memories: compare task descriptions instead of full text
            const taskSim = this._textSimilarity(
              group[i].typeData?.session?.task || '',
              group[j].typeData?.session?.task || ''
            );
            shouldMerge = taskSim >= 0.7;
          } else {
            const sim = this._textSimilarity(group[i].text, group[j].text);
            shouldMerge = sim >= 0.85;
          }

          if (shouldMerge) {
            // Keep the one with more accesses, delete the other
            const keep = group[i].accessCount >= group[j].accessCount ? group[i] : group[j];
            const remove = keep === group[i] ? group[j] : group[i];

            if (isTaskGroup) {
              // Task memories: full merge using _mergeTaskData
              const mergedData = this._mergeTaskData(keep, remove);
              await this._storage.update(keep.id, mergedData);
            } else {
              // Non-task: update confidence only
              await this._storage.update(keep.id, {
                metadata: {
                  ...keep.metadata,
                  confidence: Math.min(1.0, (keep.metadata.confidence || 0.8) + 0.1)
                }
              });
            }

            toDelete.add(remove.id);
            merged++;
          }
        }
      }

      // Delete merged duplicates
      for (const id of toDelete) {
        await this._storage.delete(id);
        deleted++;
      }
    }

    const total = (await this._storage.getAll()).length;
    console.log(`[MemoryConsolidator] Consolidation complete: ${merged} merged, ${deleted} deleted, ${total} remaining`);

    return { merged, deleted, total };
  }

  /**
   * Merge two task memories into a single combined record.
   * @param {Object} existing - The older stored task memory
   * @param {Object} newMemory - The newer incoming task memory
   * @returns {Object} { text, metadata, typeData } ready for storage.update()
   */
  _mergeTaskData(existing, newMemory) {
    const oldTD = existing.typeData || {};
    const newTD = newMemory.typeData || {};
    const oldSession = oldTD.session || {};
    const newSession = newTD.session || {};
    const oldLearned = oldTD.learned || {};
    const newLearned = newTD.learned || {};
    const oldProcs = oldTD.procedures || [];
    const newProcs = newTD.procedures || [];

    // Deduplicate arrays of objects by a key field (keep newer on conflict)
    const dedupeByName = (oldArr, newArr) => {
      const map = new Map();
      for (const item of oldArr) { if (item?.name) map.set(item.name, item); }
      for (const item of newArr) { if (item?.name) map.set(item.name, item); } // newer wins
      return Array.from(map.values());
    };

    // Deduplicate arrays of strings
    const dedupeStrings = (a, b) => [...new Set([...(a || []), ...(b || [])])];

    return {
      text: newMemory.text, // most recent description
      metadata: {
        ...existing.metadata,
        ...newMemory.metadata,
        updatedAt: Date.now()
      },
      typeData: {
        session: {
          ...newSession,
          runCount: (oldSession.runCount || 1) + 1,
          timeline: [...(oldSession.timeline || []), ...(newSession.timeline || [])],
          failures: dedupeStrings(oldSession.failures, newSession.failures)
        },
        learned: {
          selectors: dedupeByName(oldLearned.selectors || [], newLearned.selectors || []),
          siteStructure: dedupeStrings(oldLearned.siteStructure, newLearned.siteStructure),
          patterns: dedupeStrings(oldLearned.patterns, newLearned.patterns)
        },
        procedures: dedupeByName(oldProcs, newProcs)
      }
    };
  }

  /**
   * Simple text similarity using token overlap (Jaccard index)
   * @param {string} textA
   * @param {string} textB
   * @returns {number} 0-1 similarity score
   */
  _textSimilarity(textA, textB) {
    if (!textA || !textB) return 0;

    const tokensA = new Set(
      textA.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(t => t.length > 1)
    );
    const tokensB = new Set(
      textB.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(t => t.length > 1)
    );

    if (tokensA.size === 0 || tokensB.size === 0) return 0;

    let intersection = 0;
    for (const token of tokensA) {
      if (tokensB.has(token)) intersection++;
    }

    const union = tokensA.size + tokensB.size - intersection;
    return union > 0 ? intersection / union : 0;
  }
}

// Singleton
const memoryConsolidator = new MemoryConsolidator();

// Register with memory manager
if (typeof memoryManager !== 'undefined') {
  memoryManager.setConsolidator(memoryConsolidator);
}

if (typeof self !== 'undefined') {
  self.MemoryConsolidator = MemoryConsolidator;
  self.memoryConsolidator = memoryConsolidator;
}
