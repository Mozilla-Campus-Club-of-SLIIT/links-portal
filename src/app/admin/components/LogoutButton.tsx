import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import {
    faRightFromBracket,
} from "@fortawesome/free-solid-svg-icons";


export default function LogoutButton() {

    return (
        <button
            className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-red-500 px-4 py-2 text-sm font-extrabold text-white shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:-translate-x-0.5 active:translate-y-0.5 active:translate-x-0.5 transition-all hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer">
            Sign Out <FontAwesomeIcon icon={faRightFromBracket} />
        </button>
    )
}