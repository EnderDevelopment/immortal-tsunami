import { world, system, EquipmentSlot } from "@minecraft/server";

const SWORD_ID = "tsunami:immortal_tsunami_sword";
const SWORD_NAME = "Immortal Tsunami Sword";
const TSUNAMI_COOLDOWN = 8; // seconds between twin tsunami uses
const HEAL_INTERVAL = 40;   // ticks (2s) between immortal healing pulses

/** Send an actionbar message to a player. */
function notify(player, msg) {
    player.onScreenDisplay.setActionBar(msg);
}

/** Return true if the player is holding the Immortal Tsunami Sword in their main hand. */
function holdingSword(player) {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return false;
    const item = eq.getEquipment(EquipmentSlot.Mainhand);
    return item !== undefined && item.typeId === SWORD_ID;
}

/** Twin tsunami: damaging wave of water that knocks back nearby enemies. */
function twinTsunami(player) {
    const dim = player.dimension;
    const origin = player.location;
    notify(player, "§bTwin Tsunami! §3The waves crash down!");
    player.playSound("mob.dolphin.splash", { volume: 1, pitch: 0.8 });

    const entities = dim.getEntities({
        location: origin,
        maxDistance: 8,
        excludeFamilies: ["player", "armor_stand"]
    });
    for (const entity of entities) {
        if (entity.id === player.id) continue;
        try {
            entity.applyDamage(8, { cause: "entityAttack", damagingEntity: player });
            const dx = entity.location.x - origin.x;
            const dz = entity.location.z - origin.z;
            const len = Math.sqrt(dx * dx + dz * dz) || 1;
            entity.applyKnockback(dx / len, dz / len, 2.5, 0.6);
        } catch (e) { /* entity may have died from the damage */ }
    }

    // Visual water columns on both sides of the player
    for (const side of [-2, 2]) {
        for (let h = 0; h < 3; h++) {
            dim.spawnParticle("minecraft:water_evaporation_actor_emitter",
                { x: origin.x + side, y: origin.y + h, z: origin.z });
        }
    }
}

/** Absorb waves: a fully charged hit restores some of the player's air/hunger as wave energy. */
function absorbWaves(player) {
    const comp = player.getComponent("minecraft:player.hunger") ||
                 player.getComponent("minecraft:health");
    // Restore a small burst of breath when underwater (wave absorption)
    try {
        player.addEffect("minecraft:conduit_power", 200, { amplifier: 0, showParticles: false });
        player.addEffect("minecraft:dolphins_grace", 200, { amplifier: 0, showParticles: false });
    } catch (e) { /* effect not available */ }
}

/** Immortal healing: slowly regenerate the wielder while holding the sword. */
system.runInterval(() => {
    for (const player of world.getAllPlayers()) {
        if (!holdingSword(player)) continue;
        const health = player.getComponent("minecraft:health");
        if (health && health.currentValue < health.effectiveMax) {
            health.setCurrentValue(Math.min(health.currentValue + 1, health.effectiveMax));
            player.dimension.spawnParticle(
                "minecraft:heart_particle",
                { x: player.location.x, y: player.location.y + 2, z: player.location.z });
        }
    }
}, HEAL_INTERVAL);

// Absorb waves: passive aura while the sword is held (checked every 2s)
system.runInterval(() => {
    for (const player of world.getAllPlayers()) {
        if (holdingSword(player)) absorbWaves(player);
    }
}, HEAL_INTERVAL);

// Twin tsunami on sneak while holding the sword, with a cooldown
const lastUse = new Map();

world.afterEvents.entityHitEntity.subscribe((event) => {
    const player = event.damagingEntity;
    if (!player || player.typeId !== "minecraft:player") return;
    if (!holdingSword(player)) return;
    absorbWaves(player);
});

world.beforeEvents.itemUse.subscribe((event) => {
    const player = event.source;
    if (!player || player.typeId !== "minecraft:player") return;
    if (event.itemStack.typeId !== SWORD_ID) return;

    const now = system.currentTick;
    const last = lastUse.get(player.id) ?? -Infinity;
    if (now - last < TSUNAMI_COOLDOWN * 20) {
        const remaining = Math.ceil((TSUNAMI_COOLDOWN * 20 - (now - last)) / 20);
        player.onScreenDisplay.setActionBar(`§7Twin Tsunami ready in §b${remaining}s`);
        return;
    }
    lastUse.set(player.id, now);
    system.run(() => twinTsunami(player));
});

world.afterEvents.worldInitialize.subscribe(() => {
    console.log(`[Immortal Tsunami] ${SWORD_NAME} loaded. Use /give @s tsunami:immortal_tsunami_sword`);
});
