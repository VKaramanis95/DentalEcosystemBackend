export { dentistProfilesService } from "./container";
export { getMyDentistProfile, saveMyDentistProfile } from "./controllers/dentist-profiles.controller";
export { DentistProfileRequest, DentistProfileResponse, MyDentistProfileResponse } from "./dtos/dentist-profiles.dto";
export { DENTAL_SPECIALTIES, PROFILE_LANGUAGES } from "./models/dentist-profile.model";
export type { DentalSpecialty, ProfileLanguage } from "./models/dentist-profile.model";
