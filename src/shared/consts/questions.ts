export const DIFFICULTY_PERCENTAGES = {
  low: 0.5,
  medium: 0.3,
  high: 0.2,
} as const;

export type QuestionDifficulty =
  | "low"
  | "medium"
  | "high";

export type QuestionCategory =
  | "offense"
  | "defense"
  | "information"
  | "mobility"
  | "control"
  | "support"
  | "utility"
  | "unique";

export type QuestionId = string;

export type Question = {
  label: string;
  category: QuestionCategory;
  difficulty: QuestionDifficulty;
  description: string;
  retired?: boolean;
};

export const QUESTIONS: Record<QuestionId, Question> = {
  "can-deal-ability-damage": {
    label: "Deals Damage With Abilities",
    category: "offense",
    difficulty: "low",
    description:
      "Can a normal ability (not the ult) hurt enemies directly?",
  },

  "can-damage-multiple-enemies": {
    label: "Can Hit Multiple Enemies",
    category: "offense",
    difficulty: "low",
    description:
      "Can one ability hurt two or more enemies at the same time?",
  },

  "can-deal-damage-over-time": {
    label: "Deals Damage Over Time",
    category: "offense",
    difficulty: "medium",
    description:
      "Does an ability keep hurting enemies while they stand in it?",
  },

  "can-destroy-enemy-utility": {
    label: "Can Break Enemy Traps",
    category: "offense",
    difficulty: "medium",
    description:
      "Can an ability destroy an enemy trap, turret, or placed gadget?",
  },

  "can-damage-through-area": {
    label: "Damages With an Ability",
    category: "offense",
    difficulty: "medium",
    description:
      "Can this agent hurt enemies with an ability instead of a gun?",
    retired: true,
  },

  "ultimate-deals-damage": {
    label: "Ult Deals Damage",
    category: "offense",
    difficulty: "low",
    description:
      "Does this agent's ultimate hurt enemies directly?",
  },

  "ultimate-can-kill": {
    label: "Ult Can Get a Kill",
    category: "offense",
    difficulty: "high",
    description:
      "Can this agent's ultimate kill an enemy without shooting a normal gun?",
  },

  "has-a-molly": {
    label: "Has a Molly",
    category: "offense",
    difficulty: "medium",
    description:
      "Can this agent throw a damage zone on the ground like fire, acid, or nano swarm?",
  },

  "ultimate-is-a-weapon": {
    label: "Ult Gives a Weapon",
    category: "offense",
    difficulty: "high",
    description:
      "Does this agent's ultimate pull out a special weapon you aim and shoot?",
  },

  "can-create-a-wall": {
    label: "Can Make a Wall",
    category: "defense",
    difficulty: "low",
    description:
      "Can this agent build a solid wall that stops players from walking through?",
  },

  "can-block-bullets": {
    label: "Can Block Bullets",
    category: "defense",
    difficulty: "medium",
    description:
      "Can this agent block enemy bullets with a wall or shield?",
  },

  "can-create-cover": {
    label: "Can Make Cover",
    category: "defense",
    difficulty: "low",
    description:
      "Can this agent make temporary cover to hide behind?",
  },

  "can-protect-an-ally": {
    label: "Can Protect Teammates",
    category: "defense",
    difficulty: "medium",
    description:
      "Can this agent directly shield or save a teammate from danger?",
  },

  "can-deny-an-area": {
    label: "Can Block Off an Area",
    category: "defense",
    difficulty: "low",
    description:
      "Can this agent make a spot unsafe for enemies to walk into?",
  },

  "can-hold-an-area": {
    label: "Good at Holding Site",
    category: "defense",
    difficulty: "medium",
    description:
      "Does this agent have gear that slows down or stops an enemy push?",
  },

  "has-a-trap": {
    label: "Has a Trap or Trip",
    category: "defense",
    difficulty: "low",
    description:
      "Can this agent place a trap or tripwire that catches enemies?",
  },

  "can-reveal-enemies": {
    label: "Can Reveal Enemies",
    category: "information",
    difficulty: "low",
    description:
      "Can an ability show where enemies are on the screen or map?",
  },

  "can-get-information-safely": {
    label: "Can Scout Safely",
    category: "information",
    difficulty: "medium",
    description:
      "Can this agent check an area without peeking it themselves?",
  },

  "can-track-an-enemy": {
    label: "Can Chase or Track",
    category: "information",
    difficulty: "high",
    description:
      "Does an ability follow or lock onto an enemy after spotting them?",
  },

  "can-see-enemies-through-walls": {
    label: "Spots Through Walls",
    category: "information",
    difficulty: "medium",
    description:
      "Can this agent detect enemies hiding behind walls?",
  },

  "can-detect-nearby-enemies": {
    label: "Detects Nearby Enemies",
    category: "information",
    difficulty: "low",
    description:
      "Can an ability warn you when an enemy walks close to it?",
  },

  "has-a-drone-or-bot": {
    label: "Has a Drone or Bot",
    category: "information",
    difficulty: "medium",
    description:
      "Can this agent send out a drone, bot, or pet to scout?",
  },

  "has-a-movement-ability": {
    label: "Has a Movement Ability",
    category: "mobility",
    difficulty: "low",
    description:
      "Does this agent have an ability that helps them move around faster or farther?",
  },

  "can-move-faster": {
    label: "Can Move Faster",
    category: "mobility",
    difficulty: "low",
    description:
      "Can this agent boost their running speed for a short time?",
  },

  "can-dash": {
    label: "Can Dash",
    category: "mobility",
    difficulty: "high",
    description:
      "Can this agent dash forward or sideways quickly?",
  },

  "can-teleport": {
    label: "Can Teleport",
    category: "mobility",
    difficulty: "high",
    description:
      "Can this agent teleport from one spot to another instantly?",
  },

  "can-move-through-space": {
    label: "Moves in a Special Way",
    category: "mobility",
    difficulty: "medium",
    description:
      "Can this agent fly, slide, zip, or move unlike normal walking?",
  },

  "has-vertical-movement": {
    label: "Can Jump or Fly High",
    category: "mobility",
    difficulty: "medium",
    description:
      "Can an ability lift this agent high into the air?",
  },

  "can-return-to-a-location": {
    label: "Can Return to a Spot",
    category: "mobility",
    difficulty: "high",
    description:
      "Can this agent mark a spot and snap back to it later?",
  },

  "has-signature-movement": {
    label: "E Ability Moves Them",
    category: "mobility",
    difficulty: "high",
    description:
      "Does this agent's free signature (E) ability dash, jump, or teleport them?",
  },

  "can-slow-enemies": {
    label: "Can Slow Enemies",
    category: "control",
    difficulty: "low",
    description:
      "Can an ability make enemies walk slower?",
  },

  "can-restrict-movement": {
    label: "Can Stop Movement",
    category: "control",
    difficulty: "medium",
    description:
      "Can an ability trap, tether, or keep an enemy from moving freely?",
  },

  "can-push-or-pull-enemies": {
    label: "Can Push or Pull",
    category: "control",
    difficulty: "high",
    description:
      "Can an ability shove, pull, or knock enemies out of place?",
  },

  "can-concuss-enemies": {
    label: "Can Stun / Concuss",
    category: "control",
    difficulty: "medium",
    description:
      "Can an ability stun (concuss) enemies and make their screen shake?",
  },

  "can-suppress-enemies": {
    label: "Can Disable Abilities",
    category: "control",
    difficulty: "high",
    description:
      "Can this agent suppress enemies so they cannot use abilities?",
  },

  "can-detain-enemies": {
    label: "Can Detain Enemies",
    category: "control",
    difficulty: "high",
    description:
      "Can this agent detain an enemy so they cannot shoot or run away?",
  },

  "can-deafen-enemies": {
    label: "Can Muffle Sound",
    category: "control",
    difficulty: "high",
    description:
      "Can an ability make it hard for enemies to hear footsteps or shots?",
  },

  "can-impair-enemy-actions": {
    label: "Can Debuff Enemies",
    category: "control",
    difficulty: "medium",
    description:
      "Can this agent apply a negative effect that makes enemies weaker?",
    retired: true,
  },

  "has-a-rechargeable-smoke": {
    label: "Smoke Recharges",
    category: "control",
    difficulty: "high",
    description:
      "Does this agent get another smoke after a cooldown in the same round?",
  },

  "can-heal": {
    label: "Can Heal",
    category: "support",
    difficulty: "medium",
    description:
      "Can this agent heal themselves or a teammate?",
  },

  "can-heal-an-ally": {
    label: "Can Heal Teammates",
    category: "support",
    difficulty: "high",
    description:
      "Can this agent restore HP to a teammate?",
  },

  "can-heal-self": {
    label: "Can Heal Self",
    category: "support",
    difficulty: "high",
    description:
      "Can this agent restore their own HP?",
  },

  "can-revive-an-ally": {
    label: "Can Revive a Teammate",
    category: "support",
    difficulty: "high",
    description:
      "Can this agent bring a dead teammate back into the round?",
  },

  "can-help-an-ally-directly": {
    label: "Can Buff a Teammate",
    category: "support",
    difficulty: "low",
    description:
      "Can an ability directly heal, boost, or shield a teammate?",
  },

  "can-block-line-of-sight": {
    label: "Can Block Vision",
    category: "utility",
    difficulty: "low",
    description:
      "Can this agent drop a smoke or wall that blocks sight?",
  },

  "has-a-smoke": {
    label: "Has a Smoke",
    category: "utility",
    difficulty: "low",
    description:
      "Can this agent place a smoke cloud to block sight?",
  },

  "can-impair-vision": {
    label: "Blinds or Nearsights",
    category: "utility",
    difficulty: "medium",
    description:
      "Can this agent make it hard for enemies to see clearly?",
  },

  "has-a-flash": {
    label: "Has a Flash",
    category: "utility",
    difficulty: "medium",
    description:
      "Can this agent flash, blind, or nearsight enemies?",
  },

  "can-place-utility": {
    label: "Places Utility on Ground",
    category: "utility",
    difficulty: "low",
    description:
      "Can this agent put a gadget or trap down on the map?",
  },

  "has-utility-that-stays": {
    label: "Has Utility That Stays",
    category: "utility",
    difficulty: "low",
    description:
      "Does an ability stay active on the map after placing it?",
  },

  "can-control-placed-utility": {
    label: "Can Control Placed Gear",
    category: "utility",
    difficulty: "medium",
    description:
      "Can this agent trigger, aim, or move gear they already placed?",
  },

  "can-recover-utility": {
    label: "Can Pick Up Their Gear",
    category: "utility",
    difficulty: "high",
    description:
      "Can this agent pick up or recall their placed gear to use again?",
  },

  "can-reuse-an-ability": {
    label: "Can Reuse an Ability",
    category: "utility",
    difficulty: "medium",
    description:
      "Can an ability come back on cooldown or be picked up in the same round?",
  },

  "uses-thrown-or-launched-abilities": {
    label: "Throws or Launches Gear",
    category: "utility",
    difficulty: "low",
    description:
      "Does this agent throw or shoot an ability across the map?",
  },

  "can-use-abilities-through-walls": {
    label: "Works Through Walls",
    category: "utility",
    difficulty: "medium",
    description:
      "Can an ability hit an area or enemy through a wall?",
  },

  "can-place-utility-at-range": {
    label: "Places Gear Far Away",
    category: "utility",
    difficulty: "medium",
    description:
      "Can this agent place abilities far away from where they stand?",
  },

  "has-post-plant-lineup": {
    label: "Known for Lineups",
    category: "utility",
    difficulty: "high",
    description:
      "Is this agent popular for post-plant lineups to stop the defuse?",
  },

  "has-a-companion": {
    label: "Has a Pet or Summon",
    category: "unique",
    difficulty: "high",
    description:
      "Can this agent summon a pet, creature, or buddy?",
  },

  "can-create-a-copy": {
    label: "Can Make a Clone",
    category: "unique",
    difficulty: "high",
    description:
      "Can this agent spawn a fake clone to trick enemies?",
  },

  "can-become-invulnerable": {
    label: "Can Become Invincible",
    category: "unique",
    difficulty: "high",
    description:
      "Can this agent avoid taking damage for a short moment?",
  },

  "can-act-after-death": {
    label: "Useful After Dying",
    category: "unique",
    difficulty: "high",
    description:
      "Can this agent still use or control an ability after dying?",
  },

  "can-return-after-death": {
    label: "Can Come Back to Life",
    category: "unique",
    difficulty: "high",
    description:
      "Can this agent revive themselves after dying?",
  },

  "can-affect-the-spike": {
    label: "Can Affect the Spike",
    category: "unique",
    difficulty: "high",
    description:
      "Can an ability plant, defuse, or grab the Spike?",
  },

  "has-different-ability-modes": {
    label: "Has Alt-Fire Abilities",
    category: "unique",
    difficulty: "high",
    description:
      "Does an ability have two different modes or ways to fire it?",
  },

  "uses-map-targeting": {
    label: "Uses an iPad / Map View",
    category: "unique",
    difficulty: "medium",
    description:
      "Does this agent open a top-down map to place an ability?",
  },

  "has-a-special-ultimate-effect": {
    label: "Has a Unique Ult",
    category: "unique",
    difficulty: "high",
    description:
      "Does this agent's ultimate do something unusual beyond dealing damage?",
    retired: true,
  },

  "is-radiant": {
    label: "Is a Radiant",
    category: "unique",
    difficulty: "high",
    description:
      "Does this agent have natural superpowers instead of only tech?",
  },

  "was-original-launch-agent": {
    label: "2020 Launch Agent",
    category: "unique",
    difficulty: "high",
    description:
      "Was this agent in the game when VALORANT launched in 2020?",
  },

  "released-after-2022": {
    label: "Added After 2022",
    category: "unique",
    difficulty: "high",
    description:
      "Was this agent released in 2023 or later?",
  },

  "from-asia-pacific": {
    label: "From Asia-Pacific",
    category: "unique",
    difficulty: "high",
    description:
      "Is this agent from Asia or the Pacific region?",
  },

  "from-europe": {
    label: "From Europe",
    category: "unique",
    difficulty: "high",
    description:
      "Is this agent from Europe?",
  },

  "from-americas": {
    label: "From the Americas",
    category: "unique",
    difficulty: "high",
    description:
      "Is this agent from North, Central, or South America?",
  },

  "is-duelist": {
    label: "Is a Duelist",
    category: "unique",
    difficulty: "low",
    description:
      "Is this agent in the Duelist role?",
  },

  "is-controller": {
    label: "Is a Controller",
    category: "unique",
    difficulty: "low",
    description:
      "Is this agent in the Controller role?",
  },

  "is-initiator": {
    label: "Is an Initiator",
    category: "unique",
    difficulty: "low",
    description:
      "Is this agent in the Initiator role?",
  },

  "is-sentinel": {
    label: "Is a Sentinel",
    category: "unique",
    difficulty: "low",
    description:
      "Is this agent in the Sentinel role?",
  },

  "wears-mask-or-helmet": {
    label: "Wears a Mask or Helmet",
    category: "unique",
    difficulty: "low",
    description:
      "Does this agent wear a mask, visor, or helmet?",
  },

  "wears-glasses": {
    label: "Wears Glasses",
    category: "unique",
    difficulty: "medium",
    description:
      "Does this agent wear glasses or goggles?",
  },

  "has-hat-or-hood": {
    label: "Wears a Hat or Hood",
    category: "unique",
    difficulty: "low",
    description:
      "Does this agent wear a hat, beanie, beret, or hood?",
  },

  "has-facial-hair": {
    label: "Has Facial Hair",
    category: "unique",
    difficulty: "medium",
    description:
      "Does this agent have a beard or mustache?",
  },

  "is-not-human": {
    label: "Is Not Human",
    category: "unique",
    difficulty: "medium",
    description:
      "Is this agent a robot, shadow, or non-human?",
  },
};
