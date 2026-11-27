import { useEffect, useState } from "react";
import { getCurrentUser } from "../service/authService";
import { getStoredUser, saveStoredUser } from "../utils/session";

/** Muestra el usuario guardado al instante y lo refresca una vez desde la API. */
export default function useCurrentUser() {
  const [user, setUser] = useState(getStoredUser);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((currentUser) => {
        if (!active) return;
        setUser(currentUser);
        saveStoredUser(currentUser);
      })
      .catch(() => {
        // Si falla, se mantiene el usuario guardado; un 401 ya cierra la sesión en axios.
      });
    return () => {
      active = false;
    };
  }, []);

  return user;
}
