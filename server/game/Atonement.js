// ─────────────────────────────────────────────────────────────────────────────
// server/game/Atonement.js
// Making amends. A character who has withdrawn does not come back because of
// words; the player has to do something that matters to them.
// ─────────────────────────────────────────────────────────────────────────────

const plans = require('../data/atonement.json');
const { npcs } = require('../data/npcs.json');
const { NPC_STATES } = require('../../shared/constants');

const REACH     = 4;      // units from a step, generous for lag
const SIT_REACH = 6;      // units from the character
const SIT_MS    = 10_000;

const places = Object.fromEntries(npcs.map((n) => [n.id, n.location]));

/** Where a character is for this player: Nila moves into the village once invited */
const whereIs = (session, npcId) => (npcId === 'nila' && session.hasNPCFlag('nila', 'nila_invited')
  ? places.nila.inside_pos : places[npcId].world_pos);
const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

module.exports = {
  SIT_MS,
  whereIs,

  isHurt: (session, npcId) => session.getNPCRelation(npcId)?.state === NPC_STATES.FRACTURED,

  /** What is left to do in the world, for every character who has withdrawn */
  openSteps(session) {
    const open = [];
    for (const [npcId, plan] of Object.entries(plans)) {
      if (!plan.steps || !this.isHurt(session, npcId)) continue;
      const done = session.atonement[npcId] ?? [];
      const left = plan.steps.map((step, index) => ({ npcId, index, ...step })).filter((s) => !done.includes(s.index));
      open.push(...(plan.ordered ? left.slice(0, 1) : left));
    }
    return open;
  },

  /**
   * The player did something at a step.
   * @returns {null | 'progress' | 'complete'}  null if it was not possible
   */
  doStep(session, npcId, index) {
    const step = this.openSteps(session).find((s) => s.npcId === npcId && s.index === index);
    if (!step || flatDistance(session.position, step) > REACH) return null;
    const done = (session.atonement[npcId] ??= []);
    done.push(index);
    return done.length === plans[npcId].steps.length ? 'complete' : 'progress';
  },

  /** The withdrawn character this player could keep company by sitting here, if any */
  companyFor(session) {
    return Object.keys(plans).find((id) => plans[id].sit && this.isHurt(session, id)
      && flatDistance(session.position, whereIs(session, id)) <= SIT_REACH) ?? null;
  },

  /** The character comes back: open again, with a clean slate */
  forgive(session, npcId) {
    const relation = session.getNPCRelation(npcId);
    relation.dismissCount = 0;
    relation.trust = Math.max(relation.trust, 2);
    delete session.atonement[npcId];
    relation.flags.delete(`${npcId}_reconciled`); // they will want to talk about it, again if need be
    session.setNPCFlag(npcId, `${npcId}_forgave`);
    session.setNPCState(npcId, NPC_STATES.OPEN);
    session.applyAxesDelta({ Integration: 2, Connection: 1 });
    session.logEvent('atonement', { npcId });
  },
};
