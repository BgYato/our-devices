import { useContext } from "react";
import { CurrentUserContext } from "../context/currentUserContext";

/** { user, updateUser } del usuario autenticado (ver CurrentUserProvider). */
export default function useCurrentUser() {
  return useContext(CurrentUserContext);
}
