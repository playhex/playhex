import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export default class SearchPlayersParameters
{
    @IsString()
    @IsOptional()
    nicknameLike?: string;

    /**
     * Slugified before searching, so case, accents and separators are ignored:
     * "foo_b" finds "Foo Bar".
     */
    @IsString()
    @IsOptional()
    slugLike?: string;

    @IsBoolean()
    @IsOptional()
    isGuest?: boolean;

    @IsBoolean()
    @IsOptional()
    isBot?: boolean;

    /**
     * Take N first players.
     * Defaults to 10.
     */
    @IsInt()
    @Min(0)
    @Max(10)
    @IsOptional()
    limit?: number;
}
