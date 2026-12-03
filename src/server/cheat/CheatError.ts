import { TranslatableHttpError } from '../../shared/app/TranslatableHttpError.js';

export class CheatError extends TranslatableHttpError
{
    constructor(
        translationKey: string,
        httpStatus = 400,
    ) {
        super(httpStatus, translationKey);
    }
}
