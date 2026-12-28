import {
  getObjectStore,
  requestToPromise,
  runReadTransaction,
  runWriteTransaction,
} from "../db/database.js";
import { STORE_NAMES } from "../db/schema.js";

export const PAYMENT_METHOD_TYPES = Object.freeze({
  bankAccount: "bank_account",
  mobileWallet: "mobile_wallet",
  other: "other",
});

export class ExternalPartiesServiceError extends Error {
  constructor(code, message, fieldErrors = {}) {
    super(message);
    this.name = "ExternalPartiesServiceError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function createId() {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id) {
    throw new Error("A secure UUID generator is unavailable in this browser.");
  }
  return id;
}

function validateId(id, code, label) {
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new ExternalPartiesServiceError(code, `${label} is required.`);
  }
}

export function validateExternalPartyInput(input) {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  const notes = typeof input?.notes === "string" ? input.notes.trim() : "";
  const fieldErrors = {};

  if (!name) {
    fieldErrors.name = "A party name is required.";
  } else if (name.length > 100) {
    fieldErrors.name = "Party names must be 100 characters or fewer.";
  }

  if (notes.length > 500) {
    fieldErrors.notes = "Notes must be 500 characters or fewer.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ExternalPartiesServiceError(
      "INVALID_PARTY",
      "The external party details are invalid.",
      fieldErrors,
    );
  }

  return { name, notes };
}

export function validatePaymentMethodInput(input) {
  const label = typeof input?.label === "string" ? input.label.trim() : "";
  const type = input?.type;
  const identifier =
    typeof input?.identifier === "string" ? input.identifier.trim() : "";
  const notes = typeof input?.notes === "string" ? input.notes.trim() : "";
  const fieldErrors = {};

  if (!label) {
    fieldErrors.label = "A payment method label is required.";
  } else if (label.length > 60) {
    fieldErrors.label = "Labels must be 60 characters or fewer.";
  }

  if (!Object.values(PAYMENT_METHOD_TYPES).includes(type)) {
    fieldErrors.type = "Choose a supported payment method type.";
  }

  if (
    [PAYMENT_METHOD_TYPES.bankAccount, PAYMENT_METHOD_TYPES.mobileWallet].includes(
      type,
    ) &&
    !identifier
  ) {
    fieldErrors.identifier = "Enter the account number or phone number.";
  } else if (identifier.length > 100) {
    fieldErrors.identifier = "Identifiers must be 100 characters or fewer.";
  }

  if (notes.length > 300) {
    fieldErrors.notes = "Notes must be 300 characters or fewer.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ExternalPartiesServiceError(
      "INVALID_PAYMENT_METHOD",
      "The payment method details are invalid.",
      fieldErrors,
    );
  }

  return { label, type, identifier, notes };
}

function getPartyOrReject(transaction, partyId) {
  const request = getObjectStore(
    transaction,
    STORE_NAMES.externalParties,
  ).get(partyId);

  return requestToPromise(request).then((party) => {
    if (!party) {
      throw new ExternalPartiesServiceError(
        "PARTY_NOT_FOUND",
        "The requested external party does not exist.",
      );
    }
    return party;
  });
}

function getMethodOrReject(transaction, methodId) {
  const request = getObjectStore(
    transaction,
    STORE_NAMES.externalPaymentMethods,
  ).get(methodId);

  return requestToPromise(request).then((method) => {
    if (!method) {
      throw new ExternalPartiesServiceError(
        "PAYMENT_METHOD_NOT_FOUND",
        "The requested payment method does not exist.",
      );
    }
    return method;
  });
}

function saveParty(partyStore, party) {
  return requestToPromise(partyStore.put(party)).then(() => party);
}

export async function listExternalParties({
  includeArchived = false,
  search = "",
} = {}) {
  const [parties, methods] = await runReadTransaction(
    [STORE_NAMES.externalParties, STORE_NAMES.externalPaymentMethods],
    (transaction) =>
      Promise.all([
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.externalParties).getAll(),
        ),
        requestToPromise(
          getObjectStore(
            transaction,
            STORE_NAMES.externalPaymentMethods,
          ).getAll(),
        ),
      ]),
  );
  const query = search.trim().toLocaleLowerCase("ar");
  const activeMethodCounts = new Map();

  for (const method of methods) {
    if (!method.isArchived) {
      activeMethodCounts.set(
        method.partyId,
        (activeMethodCounts.get(method.partyId) || 0) + 1,
      );
    }
  }

  return parties
    .filter(
      (party) =>
        (includeArchived || !party.isArchived) &&
        (!query || party.name.toLocaleLowerCase("ar").includes(query)),
    )
    .map((party) => ({
      ...party,
      paymentMethodCount: activeMethodCounts.get(party.id) || 0,
    }))
    .sort((first, second) => first.name.localeCompare(second.name, "ar"));
}

export async function getExternalParty(partyId) {
  validateId(partyId, "INVALID_PARTY_ID", "A party ID");

  const result = await runReadTransaction(
    [STORE_NAMES.externalParties, STORE_NAMES.externalPaymentMethods],
    (transaction) =>
      Promise.all([
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.externalParties).get(partyId),
        ),
        requestToPromise(
          getObjectStore(
            transaction,
            STORE_NAMES.externalPaymentMethods,
          )
            .index("by-party-id")
            .getAll(partyId),
        ),
      ]),
  );
  const [party, paymentMethods] = result;

  if (!party) {
    throw new ExternalPartiesServiceError(
      "PARTY_NOT_FOUND",
      "The requested external party does not exist.",
    );
  }

  return {
    ...party,
    paymentMethods: paymentMethods.sort(
      (first, second) => first.createdAt.localeCompare(second.createdAt),
    ),
  };
}

export async function createExternalParty(input) {
  const details = validateExternalPartyInput(input);
  const timestamp = new Date().toISOString();
  const party = {
    id: createId(),
    ...details,
    createdAt: timestamp,
    updatedAt: timestamp,
    isArchived: false,
  };

  await runWriteTransaction(STORE_NAMES.externalParties, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.externalParties).add(party),
    ),
  );

  return party;
}

export async function updateExternalParty(partyId, input) {
  validateId(partyId, "INVALID_PARTY_ID", "A party ID");
  const details = validateExternalPartyInput(input);

  return runWriteTransaction(STORE_NAMES.externalParties, (transaction) =>
    getPartyOrReject(transaction, partyId).then((party) =>
      saveParty(getObjectStore(transaction, STORE_NAMES.externalParties), {
        ...party,
        ...details,
        updatedAt: new Date().toISOString(),
      }),
    ),
  );
}

function setPartyArchived(partyId, isArchived) {
  validateId(partyId, "INVALID_PARTY_ID", "A party ID");

  return runWriteTransaction(STORE_NAMES.externalParties, (transaction) =>
    getPartyOrReject(transaction, partyId).then((party) =>
      saveParty(getObjectStore(transaction, STORE_NAMES.externalParties), {
        ...party,
        isArchived,
        updatedAt: new Date().toISOString(),
      }),
    ),
  );
}

export function archiveExternalParty(partyId) {
  return setPartyArchived(partyId, true);
}

export function restoreExternalParty(partyId) {
  return setPartyArchived(partyId, false);
}

function requireActiveParty(transaction, partyId) {
  return getPartyOrReject(transaction, partyId).then((party) => {
    if (party.isArchived) {
      throw new ExternalPartiesServiceError(
        "PARTY_ARCHIVED",
        "New payment methods cannot be added to an archived party.",
      );
    }
    return party;
  });
}

export async function createPaymentMethod(partyId, input) {
  validateId(partyId, "INVALID_PARTY_ID", "A party ID");
  const details = validatePaymentMethodInput(input);
  const timestamp = new Date().toISOString();
  const method = {
    id: createId(),
    partyId,
    ...details,
    createdAt: timestamp,
    updatedAt: timestamp,
    isArchived: false,
  };

  await runWriteTransaction(
    [STORE_NAMES.externalParties, STORE_NAMES.externalPaymentMethods],
    (transaction) =>
      requireActiveParty(transaction, partyId).then(() =>
        requestToPromise(
          getObjectStore(
            transaction,
            STORE_NAMES.externalPaymentMethods,
          ).add(method),
        ),
      ),
  );

  return method;
}

export async function updatePaymentMethod(methodId, input) {
  validateId(methodId, "INVALID_PAYMENT_METHOD_ID", "A payment method ID");
  const details = validatePaymentMethodInput(input);

  return runWriteTransaction(
    [STORE_NAMES.externalParties, STORE_NAMES.externalPaymentMethods],
    (transaction) =>
      getMethodOrReject(transaction, methodId).then((method) =>
        requireActiveParty(transaction, method.partyId).then(() => {
          if (method.isArchived) {
            throw new ExternalPartiesServiceError(
              "PAYMENT_METHOD_ARCHIVED",
              "Restore the payment method before editing it.",
            );
          }

          const updated = {
            ...method,
            ...details,
            updatedAt: new Date().toISOString(),
          };
          return requestToPromise(
            getObjectStore(
              transaction,
              STORE_NAMES.externalPaymentMethods,
            ).put(updated),
          ).then(() => updated);
        }),
      ),
  );
}

export async function restorePaymentMethod(methodId) {
  validateId(methodId, "INVALID_PAYMENT_METHOD_ID", "A payment method ID");

  return runWriteTransaction(
    [STORE_NAMES.externalParties, STORE_NAMES.externalPaymentMethods],
    (transaction) =>
      getMethodOrReject(transaction, methodId).then((method) =>
        requireActiveParty(transaction, method.partyId).then(() => {
          const restored = {
            ...method,
            isArchived: false,
            updatedAt: new Date().toISOString(),
          };
          return requestToPromise(
            getObjectStore(
              transaction,
              STORE_NAMES.externalPaymentMethods,
            ).put(restored),
          ).then(() => restored);
        }),
      ),
  );
}

export async function removePaymentMethod(methodId) {
  validateId(methodId, "INVALID_PAYMENT_METHOD_ID", "A payment method ID");

  return runWriteTransaction(
    [STORE_NAMES.externalPaymentMethods, STORE_NAMES.transactions],
    (transaction) =>
      getMethodOrReject(transaction, methodId).then((method) => {
        const transactionStore = getObjectStore(
          transaction,
          STORE_NAMES.transactions,
        );
        const referenceRequest = transactionStore
          .index("by-external-payment-method-id")
          .count(methodId);

        return requestToPromise(referenceRequest).then((referenceCount) => {
          if (referenceCount > 0) {
            const archived = {
              ...method,
              isArchived: true,
              updatedAt: new Date().toISOString(),
            };
            return requestToPromise(
              getObjectStore(
                transaction,
                STORE_NAMES.externalPaymentMethods,
              ).put(archived),
            ).then(() => ({ removed: false, archived: true }));
          }

          return requestToPromise(
            getObjectStore(
              transaction,
              STORE_NAMES.externalPaymentMethods,
            ).delete(method.id),
          ).then(() => ({ removed: true, archived: false }));
        });
      }),
  );
}
