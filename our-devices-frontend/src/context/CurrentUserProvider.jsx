import { useCallback, useEffect, useMemo, useState } from "react";
import { getCurrentUser } from "../service/authService";
import { getStoredUser, saveStoredUser } from "../utils/session";
import { CurrentUserContext } from "./currentUserContext";

/** Muestra el usuario guardado al instante, lo refresca una vez desde la API y lo comparte. */
export function CurrentUserProvider({ children }) {
  const [user, setUser] = useState(getStoredUser);

  const updateUser = useCallback((nextUser) => {
    setUser(nextUser);
    saveStoredUser(nextUser);
  }, []);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((currentUser) => {
        if (active) updateUser(currentUser);
      })
      .catch(() => {
        // Si falla, se mantiene el usuario guardado; un 401 ya cierra la sesión en axios.
      });
    return () => {
      active = false;
    };
  }, [updateUser]);

  const value = useMemo(() => ({ user, updateUser }), [user, updateUser]);
  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>;
}
