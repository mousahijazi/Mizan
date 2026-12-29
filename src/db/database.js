import {
  DATABASE_NAME,
  DATABASE_VERSION,
  STORE_NAMES,
  upgradeDatabase,
} from "./schema.js";

const validStoreNames = new Set(Object.values(STORE_NAMES));

let databasePromise = null;
let activeDatabase = null;

export function openDatabase() {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("IndexedDB can only be opened in a browser environment."),
    );
  }

  if (!window.indexedDB) {
    return Promise.reject(
      new Error("This browser does not support IndexedDB."),
    );
  }

  if (databasePromise) {
    return databasePromise;
  }

  let request;

  try {
    request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  } catch (error) {
    const openError = new Error("Unable to request the MIZAN database open.", {
      cause: error,
    });
    return Promise.reject(openError);
  }

  let resolveRequest;
  let rejectRequest;
  let settled = false;
  let abandoned = false;
  let upgradeError = null;

  const pendingRequest = new Promise((resolve, reject) => {
    resolveRequest = resolve;
    rejectRequest = reject;
  });

  databasePromise = pendingRequest;

  const rejectOpen = (error) => {
    if (settled) {
      return;
    }

    settled = true;
    if (databasePromise === pendingRequest) {
      databasePromise = null;
    }
    rejectRequest(error);
  };

  request.onupgradeneeded = (event) => {
    if (abandoned) {
      request.transaction.abort();
      return;
    }

    try {
      upgradeDatabase(
        request.result,
        request.transaction,
        event.oldVersion,
      );
    } catch (error) {
      upgradeError = error;
      try {
        request.transaction.abort();
      } catch (abortError) {
        upgradeError = new AggregateError(
          [error, abortError],
          "The MIZAN database schema upgrade and abort both failed.",
        );
      }
    }
  };

  request.onblocked = () => {
    abandoned = true;
    rejectOpen(
      new Error(
        "The MIZAN database upgrade is blocked by another open connection. Close other app tabs and retry.",
      ),
    );
  };

  request.onerror = () => {
    rejectOpen(
      new Error("Unable to open the MIZAN IndexedDB database.", {
        cause: upgradeError || request.error,
      }),
    );
  };

  request.onsuccess = () => {
    const database = request.result;

    if (abandoned || settled) {
      database.close();
      return;
    }

    settled = true;
    activeDatabase = database;
    database.onversionchange = () => {
      database.close();
      if (activeDatabase === database) {
        activeDatabase = null;
        if (databasePromise === pendingRequest) {
          databasePromise = null;
        }
      }
    };

    resolveRequest(database);
  };

  return pendingRequest;
}

export function closeDatabase() {
  if (!activeDatabase) {
    return;
  }

  activeDatabase.close();
  activeDatabase = null;
  databasePromise = null;
}

export function getObjectStore(transaction, storeName) {
  if (!validStoreNames.has(storeName)) {
    throw new RangeError(`Unknown MIZAN object store: ${storeName}`);
  }

  return transaction.objectStore(storeName);
}

export function requestToPromise(request) {
  if (!request || typeof request.addEventListener !== "function") {
    return Promise.reject(
      new TypeError("An IndexedDB request is required."),
    );
  }

  return new Promise((resolve, reject) => {
    request.addEventListener(
      "success",
      () => resolve(request.result),
      { once: true },
    );
    request.addEventListener(
      "error",
      () =>
        reject(
          request.error || new Error("An IndexedDB request failed."),
        ),
      { once: true },
    );
  });
}

function normalizeStoreNames(storeNames) {
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];
  if (names.length === 0) {
    throw new TypeError("At least one MIZAN object store is required.");
  }

  const uniqueNames = [...new Set(names)];
  for (const name of uniqueNames) {
    if (!validStoreNames.has(name)) {
      throw new RangeError(`Unknown MIZAN object store: ${name}`);
    }
  }

  return uniqueNames;
}

function runTransaction(storeNames, mode, operation) {
  if (typeof operation !== "function") {
    return Promise.reject(
      new TypeError("A transaction operation callback is required."),
    );
  }

  let names;
  try {
    names = normalizeStoreNames(storeNames);
  } catch (error) {
    return Promise.reject(error);
  }

  return openDatabase().then((database) => {
    let transaction;
    try {
      transaction = database.transaction(names, mode);
    } catch (error) {
      throw new Error("Unable to start the MIZAN database transaction.", {
        cause: error,
      });
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let transactionComplete = false;
      let operationComplete = false;
      let operationResult;

      const rejectOnce = (error) => {
        if (settled) {
          return;
        }
        settled = true;
        reject(error);
      };

      const resolveWhenComplete = () => {
        if (!settled && transactionComplete && operationComplete) {
          settled = true;
          resolve(operationResult);
        }
      };

      const abortWithError = (error) => {
        let finalError = error;
        try {
          transaction.abort();
        } catch (abortError) {
          finalError = new AggregateError(
            [error, abortError],
            "The database operation and transaction abort both failed.",
          );
        }
        rejectOnce(finalError);
      };

      transaction.oncomplete = () => {
        transactionComplete = true;
        resolveWhenComplete();
      };

      transaction.onerror = (event) => {
        rejectOnce(
          event.target?.error ||
            transaction.error ||
            new Error("The MIZAN database transaction failed."),
        );
      };

      transaction.onabort = () => {
        rejectOnce(
          transaction.error ||
            new Error("The MIZAN database transaction was aborted."),
        );
      };

      let operationResultPromise;
      try {
        operationResultPromise = operation(transaction);
      } catch (error) {
        abortWithError(error);
        return;
      }

      Promise.resolve(operationResultPromise).then(
        (result) => {
          if (settled) {
            return;
          }
          operationResult = result;
          operationComplete = true;
          resolveWhenComplete();
        },
        (error) => {
          if (!settled) {
            abortWithError(error);
          }
        },
      );
    });
  });
}

export function runReadTransaction(storeNames, operation) {
  return runTransaction(storeNames, "readonly", operation);
}

export function runWriteTransaction(storeNames, operation) {
  return runTransaction(storeNames, "readwrite", operation);
}
